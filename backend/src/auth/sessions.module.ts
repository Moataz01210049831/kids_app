import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';

import type { AppConfigService } from '../config/app-config';

import { Session, SessionSchema } from './schemas/session.schema';
import { SessionsService } from './sessions.service';
import { TokensService } from './tokens.service';

/** Device sessions and the access tokens issued for them (shared by auth and children). */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Session.name, schema: SessionSchema }]),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: AppConfigService) => {
        const issuer = config.get('JWT_ISSUER', { infer: true });
        const audience = config.get('JWT_AUDIENCE', { infer: true });
        return {
          secret: config.get('JWT_ACCESS_SECRET', { infer: true }),
          signOptions: {
            algorithm: 'HS256',
            expiresIn: config.get('JWT_ACCESS_TTL_MINUTES', { infer: true }) * 60,
            issuer,
            audience,
          },
          verifyOptions: { algorithms: ['HS256'], issuer, audience },
        };
      },
    }),
  ],
  providers: [SessionsService, TokensService],
  exports: [SessionsService, TokensService, JwtModule],
})
export class SessionsModule {}
