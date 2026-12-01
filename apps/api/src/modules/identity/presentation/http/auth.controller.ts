import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { AuthResponse, CsrfTokenResponse } from '@board/contracts';
import type { Request, Response } from 'express';

import { Public } from '../../../../shared/presentation/http/public.decorator';
import { AuthRateLimit } from '../../../../shared/presentation/http/rate-limit';
import type { AuthenticatedRequest } from '../../../../shared/presentation/http/request-auth';
import { DomainException } from '../../../../shared/domain';
import {
  type AuthResult,
  LoginUserCommand,
  LogoutUserCommand,
  RefreshSessionCommand,
  RegisterUserCommand,
} from '../../application';
import { RefreshTokenAlreadyRotatedException } from '../../domain';
import { AuthCookies } from './auth-cookies';
import { clientInfo } from './client-info';
import { AuthResponseDto, CsrfTokenResponseDto, LoginDto, RegisterDto } from './dto/auth.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly commands: CommandBus,
    private readonly cookies: AuthCookies,
  ) {}

  @Public()
  @Get('csrf')
  @ApiOkResponse({
    type: CsrfTokenResponseDto,
    description: 'Issues (or returns) the CSRF token cookie.',
  })
  csrf(@Req() req: Request, @Res({ passthrough: true }) res: Response): CsrfTokenResponse {
    return { csrfToken: this.cookies.ensureCsrf(req, res) };
  }

  @Public()
  @AuthRateLimit()
  @Post('register')
  @ApiCreatedResponse({ type: AuthResponseDto })
  @ApiTooManyRequestsResponse()
  async register(
    @Body() body: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.commands.execute<RegisterUserCommand, AuthResult>(
      new RegisterUserCommand(body.email, body.password, body.displayName, clientInfo(req)),
    );
    return this.signedIn(res, result);
  }

  @Public()
  @AuthRateLimit()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiUnauthorizedResponse({ description: 'Invalid email or password.' })
  @ApiTooManyRequestsResponse()
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.commands.execute<LoginUserCommand, AuthResult>(
      new LoginUserCommand(body.email, body.password, clientInfo(req)),
    );
    return this.signedIn(res, result);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth()
  @ApiOkResponse({ type: AuthResponseDto, description: 'Rotates the refresh token cookie.' })
  @ApiUnauthorizedResponse()
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const token = this.cookies.refreshTokenFrom(req);
    try {
      const result = await this.commands.execute<RefreshSessionCommand, AuthResult>(
        new RefreshSessionCommand(token ?? ''),
      );
      return this.signedIn(res, result);
    } catch (error) {
      // A concurrent request already rotated the cookie — keep it; any other auth failure ends the session.
      if (
        error instanceof DomainException &&
        !(error instanceof RefreshTokenAlreadyRotatedException)
      ) {
        this.cookies.clearSession(res);
      }
      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.commands.execute(
      new LogoutUserCommand(req.auth?.sessionId ?? null, this.cookies.refreshTokenFrom(req)),
    );
    this.cookies.clearSession(res);
  }

  private signedIn(res: Response, result: AuthResult): AuthResponse {
    this.cookies.setSession(res, result.tokens);
    return { user: result.user };
  }
}
