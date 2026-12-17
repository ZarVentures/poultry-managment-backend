import { Controller, Get, Param } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { PlansService } from './plans.service';

@Controller('plans')
export class PlansController {
  constructor(private readonly plansService: PlansService) {}

  @Public()
  @Get()
  list() {
    return this.plansService.listPublished();
  }

  @Public()
  @Get(':id')
  get(@Param('id') id: string) {
    return this.plansService.getPublished(id);
  }
}
