import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { ChildrenModule } from '../children/children.module';
import { UsersModule } from '../users/users.module';

import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { ChildSessionController } from './child-session.controller';
import { ChildSessionService } from './child-session.service';
import { AccessGuard } from './guards/access.guard';
import { InviteCodesService } from './invite-codes.service';
import { PasswordHasher } from './password-hasher.service';
import { SessionsModule } from './sessions.module';

@Module({
  imports: [UsersModule, SessionsModule, ChildrenModule],
  controllers: [AuthController, ChildSessionController],
  providers: [
    AuthService,
    ChildSessionService,
    PasswordHasher,
    InviteCodesService,
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
  exports: [AuthService, PasswordHasher],
})
export class AuthModule {}
