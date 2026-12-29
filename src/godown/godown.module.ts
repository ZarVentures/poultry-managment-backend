import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GodownController } from './godown.controller';
import { GodownService } from './godown.service';
import { GodownInwardEntry } from './godown-inward.entity';
import { GodownSale } from './entities/godown-sale.entity';
import { GodownSalePayment } from './entities/godown-sale-payment.entity';
import { GodownMortality } from './godown-mortality.entity';
import { GodownExpense } from './godown-expense.entity';
import { BirdReturn } from '../sales/entities/bird-return.entity';
import { Mortality } from '../mortality/mortality.entity';
import { CagesModule } from '../cages/cages.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { PurchaseOrder } from '../purchases/entities/purchase-order.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      GodownInwardEntry,
      GodownSale,
      GodownSalePayment,
      GodownMortality,
      GodownExpense,
      BirdReturn,
      Mortality,
      PurchaseOrder,
    ]),
    CagesModule,
    PermissionsModule,
  ],
  controllers: [GodownController],
  providers: [GodownService],
  exports: [GodownService],
})
export class GodownModule { }
