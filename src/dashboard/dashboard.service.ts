import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder, ObjectLiteral } from 'typeorm';
import { Sale } from '../sales/sale.entity';
import { Expense } from '../expenses/expense.entity';
import { Vehicle } from '../vehicles/vehicle.entity';
import { PurchaseOrder } from '../purchases/entities/purchase-order.entity';
import { InventoryItem } from '../inventory/entities/inventory-item.entity';
import { GodownSale } from '../godown/entities/godown-sale.entity';
import { TenantContextService } from '../tenants/tenant-context.service';
import { ReportsService } from '../reports/reports.service';
import { normalizeBirdType } from '../common/bird-type';

@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(Sale)
    private readonly saleRepository: Repository<Sale>,
    @InjectRepository(Expense)
    private readonly expenseRepository: Repository<Expense>,
    @InjectRepository(Vehicle)
    private readonly vehicleRepository: Repository<Vehicle>,
    @InjectRepository(PurchaseOrder)
    private readonly purchaseRepository: Repository<PurchaseOrder>,
    @InjectRepository(InventoryItem)
    private readonly inventoryRepository: Repository<InventoryItem>,
    @InjectRepository(GodownSale)
    private readonly godownSaleRepository: Repository<GodownSale>,
    private readonly tenantContext: TenantContextService,
    private readonly reportsService: ReportsService,
  ) {}

  private getTenantId(): string | null {
    return this.tenantContext.getTenantId();
  }

  private tenantWhere(extra: any): any {
    const tenantId = this.getTenantId();
    return tenantId ? { ...extra, tenantId } : extra;
  }

  private applyTenant<T extends ObjectLiteral>(query: SelectQueryBuilder<T>, alias: string): SelectQueryBuilder<T> {
    const tenantId = this.getTenantId();
    if (tenantId) query.andWhere(`${alias}.tenantId = :tenantId`, { tenantId });
    return query;
  }

  private birdTypeKey(birdType?: string): string | null {
    if (!birdType || birdType === 'all') return null;
    return normalizeBirdType(birdType);
  }

  private applyBirdType<T extends ObjectLiteral>(
    query: SelectQueryBuilder<T>,
    alias: string,
    birdType?: string,
  ): SelectQueryBuilder<T> {
    const key = this.birdTypeKey(birdType);
    if (key) query.andWhere(`${alias}.birdType = :birdType`, { birdType: key });
    return query;
  }

  // IST-aware date helpers
  // DB stores dates as plain dates (no timezone), so we need to work in IST
  private currentMonthStart(): string {
    const now = new Date();
    // Get IST date components
    const istDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    return `${istDate.getFullYear()}-${String(istDate.getMonth() + 1).padStart(2, '0')}-01`;
  }
  
  private currentMonthEnd(): string {
    const now = new Date();
    // Get IST date
    const istDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const year = istDate.getFullYear();
    const month = istDate.getMonth();
    const lastDay = new Date(year, month + 1, 0).getDate();
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  }
  
  private today(): string {
    const now = new Date();
    // Get IST date
    const istDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    return `${istDate.getFullYear()}-${String(istDate.getMonth() + 1).padStart(2, '0')}-${String(istDate.getDate()).padStart(2, '0')}`;
  }
  
  private monthStart(year: number, month: number): string {
    return `${year}-${String(month + 1).padStart(2, '0')}-01`;
  }
  
  private monthEnd(year: number, month: number): string {
    const lastDay = new Date(year, month + 1, 0).getDate();
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  }

  async getDashboardKPIs(startDate?: string, endDate?: string, birdType?: string) {
    const start = startDate || this.currentMonthStart();
    const end = endDate || this.currentMonthEnd();
    const dateFilter = {
      startDate: start,
      endDate: end,
    };

    // Total Revenue MTD (use netAmount — the actual amount after deductions)
    const revenueQuery = this.saleRepository.createQueryBuilder('sale')
      .select('COALESCE(SUM(sale.netAmount), 0)', 'total')
      .addSelect('COUNT(*)', 'count')
      .addSelect('COALESCE(SUM(sale.numberOfBirds), 0)', 'totalBirds')
      .where('sale.saleDate >= :startDate AND sale.saleDate <= :endDate', dateFilter);
    this.applyTenant(revenueQuery, 'sale');
    this.applyBirdType(revenueQuery, 'sale', birdType);
    
    const revenueResult = await revenueQuery.getRawOne();
    const saleRevenue = parseFloat(revenueResult.total) || 0;
    const totalBirdsSold = parseInt(revenueResult.totalBirds) || 0;

    // Godown (gowdan) sales revenue for the same period
    const godownQuery = this.godownSaleRepository.createQueryBuilder('gs')
      .select('COALESCE(SUM(gs.totalAmount), 0)', 'total')
      .addSelect('COUNT(*)', 'count')
      .where('gs.saleDate >= :startDate AND gs.saleDate <= :endDate', dateFilter);
    this.applyTenant(godownQuery, 'gs');
    this.applyBirdType(godownQuery, 'gs', birdType);

    const godownResult = await godownQuery.getRawOne();
    const godownRevenue = parseFloat(godownResult.total) || 0;

    const totalRevenue = saleRevenue + godownRevenue;

    // Total Expenses MTD
    const expenseQuery = this.expenseRepository.createQueryBuilder('expense')
      .select('COALESCE(SUM(expense.amount), 0)', 'total')
      .where('expense.expenseDate >= :startDate AND expense.expenseDate <= :endDate', dateFilter);
    this.applyTenant(expenseQuery, 'expense');
    
    const expenseResult = await expenseQuery.getRawOne();
    const totalExpenses = parseFloat(expenseResult.total) || 0;

    // Total Active Vehicles
    const totalVehicles = await this.vehicleRepository.count({
      where: this.tenantWhere({ status: 'active' })
    });

    // Total Sales Count MTD — poultry + godown
    const poultrySalesCount = parseInt(revenueResult.count) || 0;
    const godownSalesCount = parseInt(godownResult.count) || 0;
    const totalSales = poultrySalesCount + godownSalesCount;

    const pl = await this.reportsService.getProfitLossReport(start, end, birdType);
    const plSummary = pl?.summary || {};
    const n = (v: any, fallback = 0) => {
      const x = Number(v);
      return Number.isFinite(x) ? x : fallback;
    };

    const poultryRev = n(plSummary.poultryRevenue, saleRevenue);
    const godownRev = n(plSummary.godownRevenue, godownRevenue) || godownRevenue;
    const totalRev = poultryRev + godownRev;
    const cogs = n(plSummary.cogs);
    const exp = n(plSummary.totalExpenses, totalExpenses);

    return {
      totalRevenue: totalRev,
      poultryRevenue: poultryRev,
      godownRevenue: godownRev,
      availableStock: n(plSummary.availableStock),
      openingStock: n(plSummary.openingStock),
      cogs,
      totalPurchase: n(plSummary.totalPurchase),
      totalExpenses: exp,
      profit: totalRev - cogs - exp,
      totalVehicles,
      totalSales,
      totalBirdsSold,
      period: {
        startDate: dateFilter.startDate,
        endDate: dateFilter.endDate
      }
    };
  }

  async getRevenueByProductType(startDate?: string, endDate?: string, birdType?: string) {
    const dateFilter = {
      startDate: startDate || this.currentMonthStart(),
      endDate: endDate || this.currentMonthEnd(),
    };

    const query = this.saleRepository.createQueryBuilder('sale')
      .select('sale.productType', 'productType')
      .addSelect('COALESCE(SUM(sale.netAmount), 0)', 'revenue')
      .addSelect('COUNT(*)', 'count')
      .where("sale.saleDate >= :startDate AND sale.saleDate <= :endDate", dateFilter)
      .groupBy('sale.productType');
    this.applyTenant(query, 'sale');
    this.applyBirdType(query, 'sale', birdType);

    return query.getRawMany();
  }

  async getExpensesByCategory(startDate?: string, endDate?: string) {
    const dateFilter = {
      startDate: startDate || this.currentMonthStart(),
      endDate: endDate || this.currentMonthEnd(),
    };

    const query = this.expenseRepository.createQueryBuilder('expense')
      .select('expense.category', 'category')
      .addSelect('COALESCE(SUM(expense.amount), 0)', 'amount')
      .addSelect('COUNT(*)', 'count')
      .where('expense.expenseDate >= :startDate AND expense.expenseDate <= :endDate', dateFilter)
      .groupBy('expense.category');
    this.applyTenant(query, 'expense');

    return query.getRawMany();
  }

  async getRecentSales(limit: number = 10, birdType?: string) {
    const q = this.saleRepository.createQueryBuilder('sale')
      .leftJoinAndSelect('sale.retailer', 'retailer')
      .orderBy('sale.saleDate', 'DESC')
      .addOrderBy('sale.createdAt', 'DESC')
      .take(limit);
    this.applyTenant(q, 'sale');
    this.applyBirdType(q, 'sale', birdType);
    return q.getMany();
  }

  async getRecentExpenses(limit: number = 10) {
    return this.expenseRepository.find({
      where: this.tenantWhere({}),
      order: { expenseDate: 'DESC', createdAt: 'DESC' },
      take: limit,
    });
  }

  // Advanced Analytics Methods

  async getMonthlyRevenueVsExpenses(months: number = 6, birdType?: string) {
    const monthlyData = [];
    const now = new Date();
    // Get IST date
    const istDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));

    for (let i = months - 1; i >= 0; i--) {
      const targetDate = new Date(istDate.getFullYear(), istDate.getMonth() - i, 1);
      const year = targetDate.getFullYear();
      const month = targetDate.getMonth();
      const startDate = this.monthStart(year, month);
      const endDate = this.monthEnd(year, month);

      // Revenue for the month
      const revenueQ = this.saleRepository.createQueryBuilder('sale')
        .select('COALESCE(SUM(sale.netAmount), 0)', 'total')
        .where("sale.saleDate >= :startDate AND sale.saleDate <= :endDate", { startDate, endDate });
      this.applyTenant(revenueQ, 'sale');
      this.applyBirdType(revenueQ, 'sale', birdType);
      const revenueResult = await revenueQ.getRawOne();

      // Godown revenue for the month
      const godownQ = this.godownSaleRepository.createQueryBuilder('gs')
        .select('COALESCE(SUM(gs.totalAmount), 0)', 'total')
        .where("gs.saleDate >= :startDate AND gs.saleDate <= :endDate", { startDate, endDate });
      this.applyTenant(godownQ, 'gs');
      this.applyBirdType(godownQ, 'gs', birdType);
      const godownRevenueResult = await godownQ.getRawOne();

      // Expenses for the month
      const expenseQ = this.expenseRepository.createQueryBuilder('expense')
        .select('COALESCE(SUM(expense.amount), 0)', 'total')
        .where('expense.expenseDate >= :startDate AND expense.expenseDate <= :endDate', { startDate, endDate });
      this.applyTenant(expenseQ, 'expense');
      const expenseResult = await expenseQ.getRawOne();

      const monthSaleRevenue = parseFloat(revenueResult.total) || 0;
      const monthGodownRevenue = parseFloat(godownRevenueResult.total) || 0;
      const monthTotalRevenue = monthSaleRevenue + monthGodownRevenue;
      monthlyData.push({
        month: targetDate.toLocaleString('default', { month: 'short', year: 'numeric' }),
        revenue: monthTotalRevenue,
        expenses: parseFloat(expenseResult.total) || 0,
        profit: monthTotalRevenue - (parseFloat(expenseResult.total) || 0),
      });
    }

    return monthlyData;
  }

  async getMonthlyProfitTrends(months: number = 6, birdType?: string) {
    const monthlyData = [];
    const now = new Date();
    // Get IST date
    const istDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));

    for (let i = months - 1; i >= 0; i--) {
      const targetDate = new Date(istDate.getFullYear(), istDate.getMonth() - i, 1);
      const year = targetDate.getFullYear();
      const month = targetDate.getMonth();
      const startDate = this.monthStart(year, month);
      const endDate = this.monthEnd(year, month);

      const revenueQ = this.saleRepository.createQueryBuilder('sale')
        .select('COALESCE(SUM(sale.netAmount), 0)', 'total')
        .where("sale.saleDate >= :startDate AND sale.saleDate <= :endDate", { startDate, endDate });
      this.applyTenant(revenueQ, 'sale');
      this.applyBirdType(revenueQ, 'sale', birdType);
      const revenueResult = await revenueQ.getRawOne();

      const godownQ = this.godownSaleRepository.createQueryBuilder('gs')
        .select('COALESCE(SUM(gs.totalAmount), 0)', 'total')
        .where("gs.saleDate >= :startDate AND gs.saleDate <= :endDate", { startDate, endDate });
      this.applyTenant(godownQ, 'gs');
      this.applyBirdType(godownQ, 'gs', birdType);
      const godownRevenueResult = await godownQ.getRawOne();

      const expenseQ = this.expenseRepository.createQueryBuilder('expense')
        .select('COALESCE(SUM(expense.amount), 0)', 'total')
        .where('expense.expenseDate >= :startDate AND expense.expenseDate <= :endDate', { startDate, endDate });
      this.applyTenant(expenseQ, 'expense');
      const expenseResult = await expenseQ.getRawOne();

      const monthSaleRev = parseFloat(revenueResult.total) || 0;
      const monthGodownRev = parseFloat(godownRevenueResult.total) || 0;
      const revenue = monthSaleRev + monthGodownRev;
      const expenses = parseFloat(expenseResult.total) || 0;
      const profit = revenue - expenses;

      monthlyData.push({
        month: targetDate.toLocaleString('default', { month: 'short', year: 'numeric' }),
        profit,
        profitMargin: revenue > 0 ? ((profit / revenue) * 100).toFixed(2) : 0,
      });
    }

    return monthlyData;
  }

  async getFinancialSummary(months: number = 6, birdType?: string) {
    const now = new Date();
    // Get IST date
    const istDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const startUtc = new Date(istDate.getFullYear(), istDate.getMonth() - (months - 1), 1);
    const startDate = this.monthStart(startUtc.getFullYear(), startUtc.getMonth());
    const endDate = this.today();

    // Total Revenue
    const revenueQ = this.saleRepository.createQueryBuilder('sale')
      .select('COALESCE(SUM(sale.netAmount), 0)', 'total')
      .where("sale.saleDate >= :startDate AND sale.saleDate <= :endDate", { startDate, endDate });
    this.applyTenant(revenueQ, 'sale');
    this.applyBirdType(revenueQ, 'sale', birdType);
    const revenueResult = await revenueQ.getRawOne();
    const saleRev = parseFloat(revenueResult.total) || 0;

    const godownQ = this.godownSaleRepository.createQueryBuilder('gs')
      .select('COALESCE(SUM(gs.totalAmount), 0)', 'total')
      .where("gs.saleDate >= :startDate AND gs.saleDate <= :endDate", { startDate, endDate });
    this.applyTenant(godownQ, 'gs');
    this.applyBirdType(godownQ, 'gs', birdType);
    const godownRevResult = await godownQ.getRawOne();
    const godownRev = parseFloat(godownRevResult.total) || 0;

    const totalRevenue = saleRev + godownRev;

    // Total Expenses
    const expenseQ = this.expenseRepository.createQueryBuilder('expense')
      .select('COALESCE(SUM(expense.amount), 0)', 'total')
      .where('expense.expenseDate >= :startDate AND expense.expenseDate <= :endDate', { startDate, endDate });
    this.applyTenant(expenseQ, 'expense');
    const expenseResult = await expenseQ.getRawOne();
    const totalExpenses = parseFloat(expenseResult.total) || 0;

    // Total Profit
    const totalProfit = totalRevenue - totalExpenses;

    // Average Monthly Profit
    const avgMonthlyProfit = totalProfit / months;

    // ROI
    const roi = totalExpenses > 0 ? ((totalProfit / totalExpenses) * 100).toFixed(2) : 0;

    // Revenue Per Month
    const revenuePerMonth = totalRevenue / months;

    // Expense Per Month
    const expensePerMonth = totalExpenses / months;

    return {
      totalRevenue,
      totalExpenses,
      totalProfit,
      avgMonthlyProfit,
      roi: parseFloat(roi as string),
      revenuePerMonth,
      expensePerMonth,
      profitMargin: totalRevenue > 0 ? ((totalProfit / totalRevenue) * 100).toFixed(2) : 0,
      period: {
        startDate,
        endDate,
        months,
      },
    };
  }

  async getSalesPerformanceByProduct(startDate?: string, endDate?: string, birdType?: string) {
    const dateFilter = {
      startDate: startDate || (() => { 
        const now = new Date();
        const istDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
        const s = new Date(istDate.getFullYear(), istDate.getMonth() - 5, 1); 
        return this.monthStart(s.getFullYear(), s.getMonth()); 
      })(),
      endDate: endDate || this.currentMonthEnd(),
    };

    const query = this.saleRepository.createQueryBuilder('sale')
      .select('sale.productType', 'productType')
      .addSelect('COALESCE(SUM(sale.netAmount), 0)', 'revenue')
      .addSelect('COALESCE(SUM(sale.quantity), 0)', 'quantity')
      .addSelect('COUNT(*)', 'salesCount')
      .addSelect('COALESCE(AVG(sale.unitPrice), 0)', 'avgPrice')
      .where("sale.saleDate >= :startDate AND sale.saleDate <= :endDate", dateFilter)
      .groupBy('sale.productType')
      .orderBy('revenue', 'DESC');
    this.applyTenant(query, 'sale');
    this.applyBirdType(query, 'sale', birdType);

    const results = await query.getRawMany();
    
    return results.map(r => ({
      productType: r.productType,
      revenue: parseFloat(r.revenue),
      quantity: parseFloat(r.quantity),
      salesCount: parseInt(r.salesCount),
      avgPrice: parseFloat(r.avgPrice),
    }));
  }

  async getTopExpenseCategories(limit: number = 5, startDate?: string, endDate?: string) {
    const dateFilter = {
      startDate: startDate || this.currentMonthStart(),
      endDate: endDate || this.currentMonthEnd(),
    };

    const query = this.expenseRepository.createQueryBuilder('expense')
      .select('expense.category', 'category')
      .addSelect('COALESCE(SUM(expense.amount), 0)', 'amount')
      .addSelect('COUNT(*)', 'count')
      .where('expense.expenseDate >= :startDate AND expense.expenseDate <= :endDate', dateFilter)
      .groupBy('expense.category')
      .orderBy('amount', 'DESC')
      .limit(limit);
    this.applyTenant(query, 'expense');

    const results = await query.getRawMany();
    
    return results.map(r => ({
      category: r.category,
      amount: parseFloat(r.amount),
      count: parseInt(r.count),
    }));
  }

  async getInventorySummary() {
    // Total items
    const totalItems = await this.inventoryRepository.count({ where: this.tenantWhere({}) });

    // Low stock items
    const lowStockQ = this.inventoryRepository
      .createQueryBuilder('item')
      .where('item.currentStockLevel <= item.minimumStockLevel');
    this.applyTenant(lowStockQ, 'item');
    const lowStockItems = await lowStockQ.getCount();

    // Total inventory value (sum of current stock levels)
    const valueQ = this.inventoryRepository
      .createQueryBuilder('item')
      .select('COALESCE(SUM(item.currentStockLevel), 0)', 'total');
    this.applyTenant(valueQ, 'item');
    const valueResult = await valueQ.getRawOne();
    const totalValue = parseFloat(valueResult.total) || 0;

    // Items by type
    const byTypeQ = this.inventoryRepository
      .createQueryBuilder('item')
      .select('item.itemType', 'itemType')
      .addSelect('COUNT(*)', 'count')
      .groupBy('item.itemType');
    this.applyTenant(byTypeQ, 'item');
    const byType = await byTypeQ.getRawMany();

    return {
      totalItems,
      lowStockItems,
      totalValue,
      byType: byType.map(t => ({
        itemType: t.itemType,
        count: parseInt(t.count),
      })),
    };
  }

  async getPurchaseOrdersSummary(startDate?: string, endDate?: string, birdType?: string) {
    const dateFilter = {
      startDate: startDate || this.currentMonthStart(),
      endDate: endDate || this.currentMonthEnd(),
    };

    // Total orders
    const totalOrdersQ = this.purchaseRepository
      .createQueryBuilder('po')
      .where('po.orderDate >= :startDate AND po.orderDate <= :endDate', dateFilter);
    this.applyTenant(totalOrdersQ, 'po');
    this.applyBirdType(totalOrdersQ, 'po', birdType);
    const totalOrders = await totalOrdersQ.getCount();

    // Pending orders
    const pendingOrdersQ = this.purchaseRepository
      .createQueryBuilder('po')
      .where('po.orderDate >= :startDate AND po.orderDate <= :endDate', dateFilter)
      .andWhere('po.status = :status', { status: 'pending' });
    this.applyTenant(pendingOrdersQ, 'po');
    this.applyBirdType(pendingOrdersQ, 'po', birdType);
    const pendingOrders = await pendingOrdersQ.getCount();

    // Total value
    const valueQ = this.purchaseRepository
      .createQueryBuilder('po')
      .select('COALESCE(SUM(po.netAmount), 0)', 'total')
      .where('po.orderDate >= :startDate AND po.orderDate <= :endDate', dateFilter);
    this.applyTenant(valueQ, 'po');
    this.applyBirdType(valueQ, 'po', birdType);
    const valueResult = await valueQ.getRawOne();
    const totalValue = parseFloat(valueResult.total) || 0;

    return {
      totalOrders,
      pendingOrders,
      totalValue,
      period: dateFilter,
    };
  }

  async getComprehensiveDashboard(startDate?: string, endDate?: string, birdType?: string) {
    const [
      kpis,
      revenueByProduct,
      expensesByCategory,
      monthlyTrends,
      profitTrends,
      financialSummary,
      inventorySummary,
      purchasesSummary,
    ] = await Promise.all([
      this.getDashboardKPIs(startDate, endDate, birdType),
      this.getRevenueByProductType(startDate, endDate, birdType),
      this.getExpensesByCategory(startDate, endDate),
      this.getMonthlyRevenueVsExpenses(6, birdType),
      this.getMonthlyProfitTrends(6, birdType),
      this.getFinancialSummary(6, birdType),
      this.getInventorySummary(),
      this.getPurchaseOrdersSummary(startDate, endDate, birdType),
    ]);

    return {
      kpis,
      revenueByProduct,
      expensesByCategory,
      monthlyTrends,
      profitTrends,
      financialSummary,
      inventorySummary,
      purchasesSummary,
    };
  }
}


