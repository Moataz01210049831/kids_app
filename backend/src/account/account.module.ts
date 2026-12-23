import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { ArtworksModule } from '../artworks/artworks.module';
import { OperatorKeyGuard } from '../artworks/operator/operator-key.guard';
import { AuthModule } from '../auth/auth.module';
import { SessionsModule } from '../auth/sessions.module';
import { ChildrenModule } from '../children/children.module';
import { UsersModule } from '../users/users.module';

import { AccountDeletionService } from './account-deletion.service';
import { AccountController } from './account.controller';
import { MailService } from './mail.service';
import { PasswordReset, PasswordResetSchema } from './password-reset.schema';
import { PasswordResetService } from './password-reset.service';
import { AccountWebController } from './web/account-web.controller';

/** Account deletion (app, web page, operator) and password recovery by emailed code. */
@Module({
  imports: [
    UsersModule,
    SessionsModule,
    ChildrenModule,
    ArtworksModule,
    AuthModule,
    MongooseModule.forFeature([{ name: PasswordReset.name, schema: PasswordResetSchema }]),
  ],
  controllers: [AccountController, AccountWebController],
  providers: [MailService, PasswordResetService, AccountDeletionService, OperatorKeyGuard],
  exports: [AccountDeletionService, MailService],
})
export class AccountModule {}
