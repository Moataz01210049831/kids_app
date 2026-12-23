import {
  type ArgumentsHost,
  BadRequestException,
  Body,
  Catch,
  Controller,
  type ExceptionFilter,
  Get,
  Header,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  Post,
  UseFilters,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import { AuthService } from '../../auth/auth.service';
import { Public } from '../../auth/decorators';
import { AccountDeletionService } from '../account-deletion.service';
import { PasswordResetService, RESET_ERRORS } from '../password-reset.service';

import { deletedPage, deletePage, forgotPage, type Message, MESSAGES, passwordChangedPage, resetPage } from './pages';

const MINUTE = 60_000;
const HTML_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  // Same as helmet's default policy, written out: no scripts at all, forms post to this server only.
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
} as const;

type Form = Record<string, unknown>;
const field = (form: Form | undefined, name: string, max: number): string => {
  const value = form?.[name];
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
};
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,189}\.[^\s@]{2,}$/;
const normalizeEmail = (value: string) => value.trim().toLowerCase();
const normalizeCode = (value: string) =>
  value.replace(/\s+/g, '').replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) & 0xf));

function send(response: Response, status: number, html: string): void {
  response.status(status).set(HTML_HEADERS).send(html);
}

/** A bad form value: the page shows `message` (the filter above renders it). */
class FormError extends BadRequestException {
  constructor(readonly form: Message) {
    super(form);
  }
}

/** Every error on these pages is shown as the same page with a message (never JSON, never details). */
@Catch()
class AccountPageErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('AccountWebPages');

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    if (!(error instanceof HttpException)) this.logger.error(`Account page failed: ${(error as Error).name}`);
    const code = error instanceof HttpException ? (error.getResponse() as { code?: string }).code : undefined;
    let message: Message = MESSAGES.unexpected;
    if (error instanceof FormError) message = error.form;
    else if (status === HttpStatus.TOO_MANY_REQUESTS) message = MESSAGES.tooMany;
    else if (status === HttpStatus.SERVICE_UNAVAILABLE) message = MESSAGES.emailUnavailable;
    else if (status === HttpStatus.UNAUTHORIZED) message = MESSAGES.invalidCredentials;
    else if (code === RESET_ERRORS.invalidCode) message = MESSAGES.invalidCode;
    else if (status === HttpStatus.BAD_REQUEST) message = MESSAGES.invalidInput;

    const form = request.body as Form | undefined;
    const email = field(form, 'email', 254);
    const path = request.path;
    const html = path.endsWith('/password/reset')
      ? resetPage({ email, message })
      : path.endsWith('/password/forgot')
        ? forgotPage({ email, message })
        : deletePage({ email, message });
    send(response, status, html);
  }
}

/**
 * Public web pages for people who no longer have the app (Google Play account deletion policy):
 *   <base>/v1/web/account/delete   delete the account with its email and password
 *   <base>/v1/web/password/forgot  get a reset code by email, then set a new password
 * Plain HTML forms (no JavaScript, no cookies), same rules and throttles as the app's API.
 */
@ApiExcludeController()
@Public()
@UseFilters(AccountPageErrorFilter)
@Controller('web')
export class AccountWebController {
  constructor(
    private readonly auth: AuthService,
    private readonly deletion: AccountDeletionService,
    private readonly resets: PasswordResetService,
  ) {}

  @Get('account/delete')
  @Header('Content-Type', HTML_HEADERS['Content-Type'])
  @Header('Cache-Control', HTML_HEADERS['Cache-Control'])
  @Header('Content-Security-Policy', HTML_HEADERS['Content-Security-Policy'])
  deleteForm(): string {
    return deletePage();
  }

  @Post('account/delete')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 15 * MINUTE } })
  @Header('Content-Type', HTML_HEADERS['Content-Type'])
  @Header('Cache-Control', HTML_HEADERS['Cache-Control'])
  @Header('Content-Security-Policy', HTML_HEADERS['Content-Security-Policy'])
  async delete(@Body() form: Form): Promise<string> {
    const email = normalizeEmail(field(form, 'email', 254));
    const password = typeof form?.['password'] === 'string' ? (form['password'] as string).slice(0, 128) : '';
    if (!EMAIL.test(email) || !password) throw new FormError(MESSAGES.invalidCredentials);
    if (field(form, 'confirm', 8) !== 'yes') throw new FormError(MESSAGES.confirmRequired);
    const user = await this.auth.authenticate(email, password);
    await this.deletion.deleteAccount(user._id.toHexString(), user.email);
    return deletedPage();
  }

  @Get('password/forgot')
  @Header('Content-Type', HTML_HEADERS['Content-Type'])
  @Header('Cache-Control', HTML_HEADERS['Cache-Control'])
  @Header('Content-Security-Policy', HTML_HEADERS['Content-Security-Policy'])
  forgotForm(): string {
    return forgotPage();
  }

  @Post('password/forgot')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60 * MINUTE } })
  @Header('Content-Type', HTML_HEADERS['Content-Type'])
  @Header('Cache-Control', HTML_HEADERS['Cache-Control'])
  @Header('Content-Security-Policy', HTML_HEADERS['Content-Security-Policy'])
  async forgot(@Body() form: Form): Promise<string> {
    const email = normalizeEmail(field(form, 'email', 254));
    if (!EMAIL.test(email)) throw new FormError(MESSAGES.invalidInput);
    await this.resets.request(email);
    return resetPage({ email });
  }

  @Post('password/reset')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 15 * MINUTE } })
  @Header('Content-Type', HTML_HEADERS['Content-Type'])
  @Header('Cache-Control', HTML_HEADERS['Cache-Control'])
  @Header('Content-Security-Policy', HTML_HEADERS['Content-Security-Policy'])
  async reset(@Body() form: Form): Promise<string> {
    const email = normalizeEmail(field(form, 'email', 254));
    const code = normalizeCode(field(form, 'code', 16));
    const password = typeof form?.['newPassword'] === 'string' ? (form['newPassword'] as string) : '';
    if (!EMAIL.test(email)) throw new FormError(MESSAGES.invalidInput);
    if (!/^\d{8}$/.test(code)) throw new FormError(MESSAGES.invalidCode);
    if (password.length < 8 || password.length > 128 || !/\S/.test(password))
      throw new FormError(MESSAGES.weakPassword);
    await this.resets.reset(email, code, password);
    return passwordChangedPage();
  }
}
