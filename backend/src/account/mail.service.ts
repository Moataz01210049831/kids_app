import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';

import type { AppConfigService } from '../config/app-config';
import { NodeEnv } from '../config/env.validation';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
}

export const MAIL_ERRORS = { unavailable: 'email_unavailable' } as const;

/** How many unsent messages the in-memory outbox keeps (tests and local development only). */
const OUTBOX_LIMIT = 50;

/**
 * Sends email through the hosting mailbox (SMTP, TLS required). Without SMTP_HOST: production refuses
 * (email_unavailable); tests and local development keep the messages in `outbox` instead. Message
 * contents (reset codes) and addresses are never logged.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter | null;
  private readonly from: string;
  /** Messages that were not sent because SMTP is not configured (never in production). */
  readonly outbox: OutgoingMail[] = [];
  /** False only in production without SMTP. */
  readonly available: boolean;

  constructor(@Inject(ConfigService) env: AppConfigService) {
    const host = env.get('SMTP_HOST', { infer: true });
    const port = env.get('SMTP_PORT', { infer: true });
    this.from = env.get('MAIL_FROM', { infer: true }) ?? '';
    this.available = !!host || env.get('NODE_ENV', { infer: true }) !== NodeEnv.Production;
    this.transporter = host
      ? createTransport({
          host,
          port,
          secure: env.get('SMTP_SECURE', { infer: true }) ?? port === 465,
          // Never plain text: STARTTLS is required when the connection does not start with TLS.
          requireTLS: true,
          auth: { user: env.get('SMTP_USER', { infer: true }) ?? '', pass: env.get('SMTP_PASSWORD', { infer: true }) },
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 20_000,
        })
      : null;
  }

  /** Throws email_unavailable (503) when email can't be sent at all. */
  assertAvailable(): void {
    if (!this.available) {
      throw new ServiceUnavailableException({
        message: 'Email is not available right now. Please try again later.',
        code: MAIL_ERRORS.unavailable,
      });
    }
  }

  async send(mail: OutgoingMail): Promise<void> {
    this.assertAvailable();
    if (!this.transporter) {
      this.outbox.push(mail);
      if (this.outbox.length > OUTBOX_LIMIT) this.outbox.shift();
      return;
    }
    await this.transporter.sendMail({ from: this.from, to: mail.to, subject: mail.subject, text: mail.text });
  }

  /** Fire and forget (the caller's answer must not depend on it): failures are logged without details. */
  sendInBackground(mail: OutgoingMail): void {
    this.send(mail).catch((error: Error & { code?: string }) =>
      this.logger.warn(`Email not sent: ${error.code ?? error.name}`),
    );
  }
}
