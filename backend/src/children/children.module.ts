import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { SessionsModule } from '../auth/sessions.module';
import { UsersModule } from '../users/users.module';

import { Child, ChildSchema } from './child.schema';
import { ChildrenController } from './children.controller';
import { ChildrenService } from './children.service';

@Module({
  imports: [UsersModule, SessionsModule, MongooseModule.forFeature([{ name: Child.name, schema: ChildSchema }])],
  controllers: [ChildrenController],
  providers: [ChildrenService],
  exports: [ChildrenService],
})
export class ChildrenModule {}
