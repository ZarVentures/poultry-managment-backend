import { IsString, IsOptional, IsDateString, IsEnum, MaxLength, IsArray, ValidateNested, IsNumber, IsIn } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { SaleProductType, PaymentStatusType, SaleModeType } from '../sale.entity';
import { BIRD_TYPES, BirdType, normalizeBirdType } from '../../common/bird-type';

export class CreateSalePaymentDto {
  @IsString()
  paymentMode!: string;

  @IsString()
  amount!: string;
}

export class CreateSaleCageDto {
  @IsString()
  cageId!: string;

  @IsOptional()
  @IsNumber()
  soldBirds?: number;

  @IsOptional()
  @IsNumber()
  soldWeight?: number;

  @IsOptional()
  @IsNumber()
  weightLoss?: number;
}

export class CreateSaleDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  invoiceNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  saleNo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  purchaseBillNo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  cageNo?: string;

  @IsOptional()
  @IsNumber()
  numberOfBirds?: number;

  @IsString()
  @MaxLength(150)
  customerName!: string;

  @IsDateString()
  saleDate!: string;

  @IsEnum(['from_vehicle', 'from_godown'])
  saleMode!: SaleModeType;

  @IsEnum(['eggs', 'meat', 'chicks', 'other'])
  productType!: SaleProductType;

  @IsOptional()
  @Transform(({ value }) => (value == null || value === '' ? value : normalizeBirdType(value)))
  @IsIn([...BIRD_TYPES])
  birdType?: BirdType;

  @IsOptional()
  @IsString()
  quantity?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  unit?: string;

  @IsOptional()
  @IsString()
  unitPrice?: string;

  @IsOptional()
  @IsEnum(['paid', 'pending', 'partial'])
  paymentStatus?: PaymentStatusType;

  @IsOptional()
  @IsString()
  amountReceived?: string;

  @IsOptional()
  @IsString()
  transportCharges?: string;

  @IsOptional()
  @IsString()
  loadingCharges?: string;

  @IsOptional()
  @IsString()
  commission?: string;

  @IsOptional()
  @IsString()
  otherCharges?: string;

  @IsOptional()
  @IsString()
  weightShortage?: string;

  @IsOptional()
  @IsString()
  weightShortageKg?: string;

  @IsOptional()
  @IsString()
  mortalityDeduction?: string;

  @IsOptional()
  @IsString()
  otherDeduction?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  retailerId?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateSalePaymentDto)
  payments?: CreateSalePaymentDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateSaleCageDto)
  cages?: CreateSaleCageDto[];

  // Extra fields from frontend (not stored directly)
  @IsOptional()
  @IsNumber()
  totalBirds?: number;

  @IsOptional()
  @IsNumber()
  totalWeight?: number;

  @IsOptional()
  customerRows?: any[];
}
