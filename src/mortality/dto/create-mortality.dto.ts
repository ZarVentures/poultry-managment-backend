import { IsString, IsOptional, IsDateString, IsInt, IsNumber, Min, IsIn } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { BIRD_TYPES, BirdType, normalizeBirdType } from '../../common/bird-type';

export class CreateMortalityDto {
  @IsOptional()
  @IsString()
  purchaseInvoiceNo?: string;

  @IsDateString()
  purchaseDate!: string;

  @IsOptional()
  @IsString()
  farmerName?: string;

  @IsOptional()
  @IsString()
  farmLocation?: string;

  @IsOptional()
  @IsString()
  cageIdNumber?: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  totalBirdsPurchased!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  numberOfBirdsDied?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  weightOfDeadBirds?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  ratePerKg?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  amount?: number;

  @IsOptional()
  @IsString()
  cause?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsIn(['godown', 'travel_sales'])
  source?: 'godown' | 'travel_sales';

  @IsOptional()
  @Transform(({ value }) => (value == null || value === '' ? value : normalizeBirdType(value)))
  @IsIn([...BIRD_TYPES])
  birdType?: BirdType;
}
