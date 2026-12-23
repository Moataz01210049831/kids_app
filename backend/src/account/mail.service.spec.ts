import type { AppConfigService } from '../config/app-config';

import { MailService } from './mail.service';

const config = (values: Record<string, unknown>) =>
  ({ get: (key: string) => values[key] }) as unknown as AppConfigService;

describe('MailService', () => {
  it('production without SMTP: email is unavailable (503 email_unavailable), nothing is kept', async () => {
    const mail = new MailService(config({ NODE_ENV: 'production', SMTP_PORT: 465 }));
    expect(mail.available).toBe(false);
    await expect(mail.send({ to: 'a@b.co', subject: 's', text: 't' })).rejects.toMatchObject({
      response: { code: 'email_unavailable' },
    });
    expect(mail.outbox).toHaveLength(0);
  });

  it('tests and local development without SMTP keep messages in memory (bounded)', async () => {
    const mail = new MailService(config({ NODE_ENV: 'test', SMTP_PORT: 465 }));
    for (let i = 0; i < 60; i++) await mail.send({ to: `${i}@b.co`, subject: 's', text: 't' });
    expect(mail.outbox).toHaveLength(50);
    expect(mail.outbox[0].to).toBe('10@b.co');
  });

  it('with SMTP it is available in production', () => {
    const mail = new MailService(
      config({
        NODE_ENV: 'production',
        SMTP_HOST: 'mail.example.com',
        SMTP_PORT: 465,
        SMTP_USER: 'mailbox@example.com',
        SMTP_PASSWORD: 'secret',
        MAIL_FROM: 'App <mailbox@example.com>',
      }),
    );
    expect(mail.available).toBe(true);
  });
});
