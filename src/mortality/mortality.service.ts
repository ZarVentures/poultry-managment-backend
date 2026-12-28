import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { Mortality } from './mortality.entity';
import { CreateMortalityDto } from './dto/create-mortality.dto';
import { UpdateMortalityDto } from './dto/update-mortality.dto';
import { PurchaseOrder } from '../purchases/entities/purchase-order.entity';
import { GodownMortality } from '../godown/godown-mortality.entity';
import { GodownService } from '../godown/godown.service';
import { CagesService } from '../cages/cages.service';
import { TenantContextService } from '../tenants/tenant-context.service';
import { DEFAULT_BIRD_TYPE, normalizeBirdType } from '../common/bird-type';

@Injectable()
export class MortalityService {
  constructor(
    @InjectRepository(Mortality)
    private mortalityRepository: Repository<Mortality>,
    @InjectRepository(PurchaseOrder)
    private purchaseOrderRepository: Repository<PurchaseOrder>,
    @InjectRepository(GodownMortality)
    private godownMortalityRepository: Repository<GodownMortality>,
    private readonly godownService: GodownService,
    private readonly cagesService: CagesService,
    private readonly tenantContext: TenantContextService,
  ) {}

  private getTenantId(): string | null {
    return this.tenantContext.getTenantId();
  }

  private tenantWhere(extra: any): any {
    const tenantId = this.getTenantId();
    return tenantId ? { ...extra, tenantId } : extra;
  }

  private applyTenantMortality(query: SelectQueryBuilder<Mortality>): SelectQueryBuilder<Mortality> {
    const tenantId = this.getTenantId();
    if (tenantId) query.andWhere('mortality.tenantId = :tenantId', { tenantId });
    return query;
  }

  private applyTenantGodown(query: SelectQueryBuilder<GodownMortality>): SelectQueryBuilder<GodownMortality> {
    const tenantId = this.getTenantId();
    if (tenantId) query.andWhere('gm.tenantId = :tenantId', { tenantId });
    return query;
  }

  async create(createMortalityDto: CreateMortalityDto): Promise<Mortality> {
    // Generate record number
    const count = await this.mortalityRepository.count();
    const recordNumber = `MRT-${Date.now()}-${count + 1}`;

    const invoiceNo = (createMortalityDto.purchaseInvoiceNo || '').trim();
    // Find purchase order by invoice number (optional)
    const purchaseOrder = invoiceNo && invoiceNo !== 'N/A'
      ? await this.purchaseOrderRepository.findOne({
          where: this.tenantWhere({ orderNumber: invoiceNo }),
          relations: ['cages'],
        })
      : null;

    const weight = Number(createMortalityDto.weightOfDeadBirds) || 0;
    const rate = Number(createMortalityDto.ratePerKg) || 0;
    const amount =
      createMortalityDto.amount != null
        ? Number(createMortalityDto.amount)
        : weight > 0 && rate > 0
          ? weight * rate
          : undefined;

    const source = createMortalityDto.source === 'godown' ? 'godown' : 'travel_sales';
    const died = Number(createMortalityDto.numberOfBirdsDied) || 0;
    const isBulkLot = this.isBulkLot(purchaseOrder);
    if (source === 'godown') {
      await this.assertGodownBirdsAvailable(
        died,
        0,
        normalizeBirdType(createMortalityDto.birdType || DEFAULT_BIRD_TYPE),
      );
    }
    if (source === 'travel_sales') {
      if (isBulkLot && purchaseOrder) {
        await this.assertBulkLot(purchaseOrder, died, weight);
      } else {
        await this.assertTravelSalesCage(createMortalityDto, died);
      }
    }

    const birdType = source === 'travel_sales' && purchaseOrder
      ? normalizeBirdType(purchaseOrder.birdType)
      : normalizeBirdType(createMortalityDto.birdType || DEFAULT_BIRD_TYPE);

    const mortality = this.mortalityRepository.create({
      ...createMortalityDto,
      source,
      birdType,
      purchaseInvoiceNo: invoiceNo || 'N/A',
      farmerName: createMortalityDto.farmerName || 'N/A',
      cause: createMortalityDto.cause || '',
      cageIdNumber: isBulkLot ? 'BULK' : (createMortalityDto.cageIdNumber || undefined),
      recordNumber,
      purchaseOrderId: purchaseOrder?.id,
      amount,
      tenantId: this.getTenantId() ?? undefined,
    });

    const saved = await this.mortalityRepository.save(mortality);
    if (source === 'godown') {
      await this.syncGodownMortality(saved);
    }
    if (source === 'travel_sales' && isBulkLot && purchaseOrder) {
      await this.applyBulkMortality(purchaseOrder, weight, died);
    } else if (source === 'travel_sales') {
      await this.cagesService.deductTravelMortalityBirds(
        saved.purchaseOrderId!,
        saved.cageIdNumber!,
        died,
        Number(saved.weightOfDeadBirds) || 0,
      );
    }
    return this.findOne(saved.id);
  }

  async findAll(): Promise<Mortality[]> {
    const where: any = {};
    const tenantId = this.getTenantId();
    if (tenantId) where.tenantId = tenantId;
    return this.mortalityRepository.find({
      where,
      relations: ['purchaseOrder'],
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string): Promise<Mortality> {
    const mortality = await this.mortalityRepository.findOne({
      where: this.tenantWhere({ id }),
      relations: ['purchaseOrder'],
    });

    if (!mortality) {
      throw new NotFoundException(`Mortality record with ID ${id} not found`);
    }

    return mortality;
  }

  async update(id: string, updateMortalityDto: UpdateMortalityDto): Promise<Mortality> {
    const mortality = await this.findOne(id);
    const previousSource = mortality.source;
    const previousBirds = Number(mortality.numberOfBirdsDied) || 0;
    const previousDeadWeight = Number(mortality.weightOfDeadBirds) || 0;
    const previousCage = mortality.cageIdNumber;
    const previousPurchaseOrderId = mortality.purchaseOrderId;
    const previousBirdType = normalizeBirdType(mortality.birdType);

    // If purchase invoice changed, update the relation
    if (updateMortalityDto.purchaseInvoiceNo && 
        updateMortalityDto.purchaseInvoiceNo !== mortality.purchaseInvoiceNo) {
      const purchaseOrder = await this.purchaseOrderRepository.findOne({
        where: this.tenantWhere({ orderNumber: updateMortalityDto.purchaseInvoiceNo }),
      });
      mortality.purchaseOrderId = purchaseOrder?.id;
    }

    Object.assign(mortality, updateMortalityDto);
    if (updateMortalityDto.source) {
      mortality.source = updateMortalityDto.source === 'godown' ? 'godown' : 'travel_sales';
    }
    if (mortality.source === 'travel_sales' && !mortality.purchaseOrderId && mortality.purchaseInvoiceNo) {
      const purchaseOrder = await this.purchaseOrderRepository.findOne({
        where: this.tenantWhere({ orderNumber: mortality.purchaseInvoiceNo }),
      });
      mortality.purchaseOrderId = purchaseOrder?.id;
    }

    const weight = Number(mortality.weightOfDeadBirds) || 0;
    const rate = Number(mortality.ratePerKg) || 0;
    if (weight > 0 && rate > 0) {
      mortality.amount = weight * rate;
    }

    const previousPo = previousPurchaseOrderId
      ? await this.purchaseOrderRepository.findOne({ where: this.tenantWhere({ id: previousPurchaseOrderId }) })
      : null;
    const nextPo = mortality.purchaseOrderId
      ? await this.purchaseOrderRepository.findOne({ where: this.tenantWhere({ id: mortality.purchaseOrderId }) })
      : null;
    const previousWasBulk = this.isBulkLot(previousPo) || (previousCage || '').toUpperCase() === 'BULK';
    const nextIsBulk = this.isBulkLot(nextPo);

    if (mortality.source === 'travel_sales' && nextPo) {
      mortality.birdType = normalizeBirdType(nextPo.birdType);
    } else if (updateMortalityDto.birdType) {
      mortality.birdType = normalizeBirdType(updateMortalityDto.birdType);
    } else if (!mortality.birdType) {
      mortality.birdType = DEFAULT_BIRD_TYPE;
    }

    if (mortality.source === 'godown') {
      const creditBack =
        previousSource === 'godown' && previousBirdType === normalizeBirdType(mortality.birdType)
          ? previousBirds
          : 0;
      await this.assertGodownBirdsAvailable(
        Number(mortality.numberOfBirdsDied) || 0,
        creditBack,
        normalizeBirdType(mortality.birdType),
      );
    }
    if (mortality.source === 'travel_sales') {
      if (nextIsBulk && nextPo) {
        const sameLot = previousSource === 'travel_sales' && previousWasBulk && previousPurchaseOrderId === mortality.purchaseOrderId;
        await this.assertBulkLot(
          nextPo,
          Number(mortality.numberOfBirdsDied) || 0,
          Number(mortality.weightOfDeadBirds) || 0,
          sameLot ? previousBirds : 0,
          sameLot ? previousDeadWeight : 0,
        );
        mortality.cageIdNumber = 'BULK';
      } else {
        const sameCage =
          previousSource === 'travel_sales' &&
          !previousWasBulk &&
          previousPurchaseOrderId === mortality.purchaseOrderId &&
          (previousCage || '').trim().toLowerCase() === (mortality.cageIdNumber || '').trim().toLowerCase();
        await this.assertTravelSalesCage(mortality, Number(mortality.numberOfBirdsDied) || 0, sameCage ? previousBirds : 0);
      }
    }

    mortality.updatedAt = new Date();

    const saved = await this.mortalityRepository.save(mortality);
    if (saved.source === 'godown') {
      await this.syncGodownMortality(saved);
    } else {
      await this.removeLinkedGodownMortality(saved);
    }
    if (previousSource === 'travel_sales' && previousWasBulk && previousPo) {
      await this.revertBulkMortality(previousPo, previousDeadWeight, previousBirds);
    } else if (previousSource === 'travel_sales' && previousPurchaseOrderId && previousCage && (previousCage || '').toUpperCase() !== 'BULK') {
      await this.cagesService.restoreTravelMortalityBirds(
        previousPurchaseOrderId,
        previousCage,
        previousBirds,
        previousDeadWeight,
      );
    }
    const freshNext = saved.purchaseOrderId
      ? await this.purchaseOrderRepository.findOne({ where: this.tenantWhere({ id: saved.purchaseOrderId }) })
      : null;
    if (saved.source === 'travel_sales' && this.isBulkLot(freshNext) && freshNext) {
      await this.applyBulkMortality(
        freshNext,
        Number(saved.weightOfDeadBirds) || 0,
        Number(saved.numberOfBirdsDied) || 0,
      );
    } else if (saved.source === 'travel_sales' && saved.purchaseOrderId && saved.cageIdNumber && saved.cageIdNumber.toUpperCase() !== 'BULK') {
      await this.cagesService.deductTravelMortalityBirds(
        saved.purchaseOrderId,
        saved.cageIdNumber,
        Number(saved.numberOfBirdsDied) || 0,
        Number(saved.weightOfDeadBirds) || 0,
      );
    }
    return this.findOne(saved.id);
  }

  async remove(id: string): Promise<void> {
    const mortality = await this.findOne(id);
    await this.removeLinkedGodownMortality(mortality);
    if (mortality.source === 'travel_sales' && mortality.purchaseOrderId) {
      const po = await this.purchaseOrderRepository.findOne({
        where: this.tenantWhere({ id: mortality.purchaseOrderId }),
      });
      if (this.isBulkLot(po) || (mortality.cageIdNumber || '').toUpperCase() === 'BULK') {
        if (po) {
          await this.revertBulkMortality(
            po,
            Number(mortality.weightOfDeadBirds) || 0,
            Number(mortality.numberOfBirdsDied) || 0,
          );
        }
      } else if (mortality.cageIdNumber) {
        await this.cagesService.restoreTravelMortalityBirds(
          mortality.purchaseOrderId,
          mortality.cageIdNumber,
          Number(mortality.numberOfBirdsDied) || 0,
          Number(mortality.weightOfDeadBirds) || 0,
        );
      }
    }
    await this.mortalityRepository.remove(mortality);
  }

  async getStats(startDate?: string, endDate?: string, birdType?: string) {
    const query = this.mortalityRepository.createQueryBuilder('mortality');

    this.applyTenantMortality(query);

    // Filter by purchaseDate (same field used on mortality page date filter)
    if (startDate) {
      query.andWhere('mortality.purchaseDate >= :startDate', { startDate });
    }
    if (endDate) {
      query.andWhere('mortality.purchaseDate <= :endDate', { endDate });
    }
    if (birdType && birdType !== 'all') {
      query.andWhere('mortality.birdType = :birdType', { birdType: normalizeBirdType(birdType) });
    }

    const mortalities = await query.getMany();

    const totalBirdsPurchased = mortalities.reduce(
      (sum, m) => sum + (Number(m.totalBirdsPurchased) || 0),
      0,
    );
    const farmDeaths = mortalities
      .filter((m) => m.source !== 'godown')
      .reduce((sum, m) => sum + (Number(m.numberOfBirdsDied) || 0), 0);
    const totalWeight = mortalities
      .filter((m) => m.source !== 'godown')
      .reduce((sum, m) => sum + (Number(m.weightOfDeadBirds) || 0), 0);

    // Include godown mortality so dashboard bird count matches all mortality records
    const godownQuery = this.godownMortalityRepository.createQueryBuilder('gm');
    this.applyTenantGodown(godownQuery);
    if (startDate) {
      godownQuery.andWhere('gm.mortalityDate >= :startDate', { startDate });
    }
    if (endDate) {
      godownQuery.andWhere('gm.mortalityDate <= :endDate', { endDate });
    }
    if (birdType && birdType !== 'all') {
      godownQuery.andWhere('gm.birdType = :gmBirdType', { gmBirdType: normalizeBirdType(birdType) });
    }
    const godownMortalities = await godownQuery.getMany();
    const godownDeaths = godownMortalities.reduce(
      (sum, m) => sum + (Number(m.numberOfBirdsDied) || 0),
      0,
    );
    const godownWeight = godownMortalities.reduce(
      (sum, m) => sum + (Number(m.weightOfDeadBirds) || 0),
      0,
    );

    const linkedGodownIds = new Set(
      mortalities.filter((m) => m.godownMortalityId).map((m) => String(m.godownMortalityId)),
    );
    const orphanGodownRecords = godownMortalities.filter((g) => !linkedGodownIds.has(String(g.id))).length;

    const totalBirdsDeath = farmDeaths + godownDeaths;
    const totalValue = totalBirdsDeath * 150;

    return {
      totalBirdsPurchased,
      totalBirdsDeath,
      farmDeaths,
      godownDeaths,
      totalWeight: totalWeight + godownWeight,
      totalValue,
      totalRecords: mortalities.length + orphanGodownRecords,
    };
  }

  private isBulkLot(po?: PurchaseOrder | null): boolean {
    return po?.purchaseMode === 'bulk';
  }

  private async assertBulkLot(
    purchaseOrder: PurchaseOrder,
    requestedBirds: number,
    deadKg: number,
    creditBirds = 0,
    creditKg = 0,
  ) {
    if (!(Number(deadKg) > 0)) {
      throw new BadRequestException('Dead weight in kg is required for bulk lot mortality');
    }
    const remainingKg = Number(purchaseOrder.remainingWeight ?? purchaseOrder.totalWeight ?? 0) + Number(creditKg || 0);
    if (deadKg > remainingKg + 0.001) {
      throw new BadRequestException(`Dead weight exceeds remaining ${remainingKg.toFixed(2)} kg on this bulk lot`);
    }
    const remainingBirds = purchaseOrder.remainingBirds != null
      ? Number(purchaseOrder.remainingBirds) + Number(creditBirds || 0)
      : null;
    const died = Math.floor(Number(requestedBirds) || 0);
    if (remainingBirds != null && died > remainingBirds) {
      throw new BadRequestException(
        `Cannot record ${died} birds died. Bulk lot has only ${remainingBirds} birds remaining.`,
      );
    }
  }

  private async applyBulkMortality(purchase: PurchaseOrder, deadKg: number, diedBirds: number): Promise<void> {
    const remainingKg = Number(purchase.remainingWeight ?? purchase.totalWeight ?? 0);
    if (deadKg > remainingKg + 0.001) {
      throw new BadRequestException(`Dead weight exceeds remaining ${remainingKg.toFixed(2)} kg`);
    }
    const remainingBirds = purchase.remainingBirds != null ? Number(purchase.remainingBirds) : null;
    if (remainingBirds != null && diedBirds > remainingBirds) {
      throw new BadRequestException(`Died birds exceed remaining ${remainingBirds}`);
    }
    purchase.remainingWeight = Math.max(0, remainingKg - deadKg);
    if (remainingBirds != null) {
      purchase.remainingBirds = Math.max(0, remainingBirds - diedBirds);
    }
    await this.purchaseOrderRepository.update(purchase.id, {
      remainingWeight: purchase.remainingWeight,
      remainingBirds: purchase.remainingBirds,
    });
  }

  private async revertBulkMortality(purchase: PurchaseOrder, deadKg: number, diedBirds: number): Promise<void> {
    const remainingKg = Number(purchase.remainingWeight ?? 0) + Number(deadKg || 0);
    const cap = Number(purchase.totalWeight || remainingKg);
    purchase.remainingWeight = Math.min(cap, remainingKg);
    if (purchase.remainingBirds != null || purchase.totalBirds != null) {
      const restored = Number(purchase.remainingBirds ?? 0) + Number(diedBirds || 0);
      const birdCap = purchase.totalBirds != null ? Number(purchase.totalBirds) : restored;
      purchase.remainingBirds = Math.min(birdCap, restored);
    }
    await this.purchaseOrderRepository.update(purchase.id, {
      remainingWeight: purchase.remainingWeight,
      remainingBirds: purchase.remainingBirds,
    });
  }

  private async assertTravelSalesCage(
    data: { purchaseInvoiceNo?: string; cageIdNumber?: string; purchaseOrderId?: string },
    requestedBirds: number,
    creditBack = 0,
  ) {
    const invoiceNo = (data.purchaseInvoiceNo || '').trim();
    const cageLabel = (data.cageIdNumber || '').trim();
    if (!invoiceNo || invoiceNo === 'N/A') {
      throw new BadRequestException('Please select Purchase Bill No for travel sales mortality');
    }
    if (!cageLabel) {
      throw new BadRequestException('Please select Cage No for travel sales mortality');
    }

    const purchaseOrder = data.purchaseOrderId
      ? await this.purchaseOrderRepository.findOne({ where: this.tenantWhere({ id: data.purchaseOrderId }) })
      : await this.purchaseOrderRepository.findOne({ where: this.tenantWhere({ orderNumber: invoiceNo }) });
    if (!purchaseOrder) {
      throw new BadRequestException(`Purchase bill ${invoiceNo} not found`);
    }

    const cage = await this.cagesService.findTravelMortalityCage(purchaseOrder.id, cageLabel);
    if (!cage) {
      throw new BadRequestException(`Cage ${cageLabel} not found on this purchase bill for travel sales`);
    }
    if (cage.status !== 'pending' && cage.status !== 'on_vehicle') {
      throw new BadRequestException(
        `Cage ${cageLabel} is ${String(cage.status).replace('_', ' ')} and cannot be used for travel sales mortality`,
      );
    }

    const requested = Math.floor(Number(requestedBirds) || 0);
    if (requested <= 0) {
      throw new BadRequestException('Number of birds died must be greater than 0');
    }
    const available = Math.max(0, (Number(cage.numberOfBirds) || 0) + (Number(creditBack) || 0));
    if (available <= 0) {
      throw new BadRequestException(`Cage ${cageLabel} has 0 birds. Cannot record travel sales mortality.`);
    }
    if (requested > available) {
      throw new BadRequestException(
        `Cannot record ${requested} birds died. Cage ${cageLabel} has only ${available} birds.`,
      );
    }
  }

  private async assertGodownBirdsAvailable(requestedBirds: number, creditBack = 0, birdType?: string) {
    const requested = Math.floor(Number(requestedBirds) || 0);
    if (requested <= 0) {
      throw new BadRequestException('Number of birds died must be greater than 0');
    }

    const summary = await this.godownService.getSummary();
    const type = birdType ? normalizeBirdType(birdType) : undefined;
    const typedStock = type
      ? (summary.byType || []).find((row: { birdType?: string; birds?: number }) => normalizeBirdType(row.birdType) === type)?.birds
      : undefined;
    const baseStock = typedStock != null ? Number(typedStock) : (Number(summary.currentStock) || 0);
    const available = Math.max(0, baseStock + (Number(creditBack) || 0));

    if (available <= 0) {
      throw new BadRequestException(
        type
          ? `Cannot record godown mortality. ${type} stock in godown is 0.`
          : 'Cannot record godown mortality. Godown has 0 birds in stock.',
      );
    }
    if (requested > available) {
      throw new BadRequestException(
        `Cannot record ${requested} birds died. Only ${available} birds available in godown${type ? ` for ${type}` : ''}.`,
      );
    }
  }

  private async syncGodownMortality(mortality: Mortality) {
    const payload = {
      mortalityDate: mortality.purchaseDate,
      numberOfBirdsDied: Number(mortality.numberOfBirdsDied) || 0,
      weightOfDeadBirds: mortality.weightOfDeadBirds != null ? Number(mortality.weightOfDeadBirds) : undefined,
      reason: mortality.cause || undefined,
      notes: mortality.notes || undefined,
      birdType: normalizeBirdType(mortality.birdType),
      tenantId: this.getTenantId() ?? undefined,
    };

    if (mortality.godownMortalityId) {
      const existing = await this.godownMortalityRepository.findOne({
        where: this.tenantWhere({ id: mortality.godownMortalityId }),
      });
      if (existing) {
        Object.assign(existing, payload);
        existing.updatedAt = new Date();
        await this.godownMortalityRepository.save(existing);
        return;
      }
    }

    const created = await this.godownMortalityRepository.save(
      this.godownMortalityRepository.create(payload),
    );
    mortality.godownMortalityId = created.id;
    await this.mortalityRepository.update(mortality.id, { godownMortalityId: created.id });
  }

  private async removeLinkedGodownMortality(mortality: Mortality) {
    if (!mortality.godownMortalityId) return;
    await this.godownMortalityRepository.delete({ id: mortality.godownMortalityId });
    mortality.godownMortalityId = undefined;
    if (mortality.id) {
      await this.mortalityRepository.update(mortality.id, { godownMortalityId: null as any });
    }
  }
}
