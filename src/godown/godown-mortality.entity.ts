import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { GodownInwardEntry } from './godown-inward.entity';
import { BirdType, DEFAULT_BIRD_TYPE } from '../common/bird-type';

@Entity('godown_mortality')
export class GodownMortality {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ name: 'mortality_date', type: 'date' })
  mortalityDate!: string;

  @Column({ name: 'bird_type', type: 'varchar', length: 30, default: DEFAULT_BIRD_TYPE })
  birdType!: BirdType;

  @Column({ name: 'godown_inward_id', type: 'bigint', nullable: true })
  godownInwardId?: string;

  @ManyToOne(() => GodownInwardEntry, { nullable: true })
  @JoinColumn({ name: 'godown_inward_id' })
  godownInward?: GodownInwardEntry;

  @Column({ name: 'number_of_birds_died', type: 'integer' })
  numberOfBirdsDied!: number;

  @Column({ name: 'weight_of_dead_birds', type: 'numeric', precision: 10, scale: 2, nullable: true })
  weightOfDeadBirds?: number;

  @Column({ type: 'text', nullable: true })
  reason?: string;

  @Column({ type: 'text', nullable: true })
  notes?: string;

  @Column({ name: 'tenant_id', type: 'bigint', nullable: true })
  tenantId?: string;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'NOW()' })
  createdAt!: Date;

  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'NOW()' })
  updatedAt!: Date;
}
