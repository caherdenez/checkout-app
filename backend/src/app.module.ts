import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CompositionModule } from './composition.module';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), CompositionModule],
})
export class AppModule {}
