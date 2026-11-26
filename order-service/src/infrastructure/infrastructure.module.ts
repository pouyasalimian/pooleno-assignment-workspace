import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaService } from './database/prisma.service.js';
import { validateEnvironment } from '../configs/environment.validation.js';

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
  ],
  providers: [PrismaService],
  exports: [PrismaService],
})
export class InfrastructureModule {}
