process.env.UV_THREADPOOL_SIZE = process.env.UV_THREADPOOL_SIZE || '64';
import { TenantContextInterceptor } from './common';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger, RequestMethod } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common';
import { TransformInterceptor } from './common';

type NestLogLevel = 'log' | 'error' | 'warn' | 'debug' | 'verbose' | 'fatal';
/**
 * LOG_LEVEL = error | warn | log | debug | verbose (each includes the more severe levels).
 * Default: `log` in production (debug/verbose lines are synchronous stdout writes on the request
 * thread: under load they cost more CPU than the requests themselves), `debug` elsewhere.
 */
function resolveLogLevels(): NestLogLevel[] {
  const order: NestLogLevel[] = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'];
  const wanted = (process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'log' : 'debug')).toLowerCase() as NestLogLevel;
  const idx = order.indexOf(wanted);
  return order.slice(0, idx >= 0 ? idx + 1 : 4);
}

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  const app = await NestFactory.create(AppModule, {
    logger: resolveLogLevels(),
    // Keep req.rawBody so signed webhooks (corporate payout provider callback) are verified
    // over the exact bytes received. JSON parsing of req.body is unchanged.
    rawBody: true,
  });

  const configService = app.get(ConfigService);
  const port = configService.get<number>('app.port') || 3000;
  const apiPrefix = configService.get<string>('app.apiPrefix') || 'api/v1';

  // Global prefix (with direct exclusion for static uploads access)
  app.setGlobalPrefix(apiPrefix, {
    exclude: [
      { path: '', method: RequestMethod.GET },
      'uploads/:filename',
      'uploads',
      'api/v1/uploads/:filename',
    ],
  });

  // Global validation pipe — enforces DTO validation
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: false,
      },
    }),
  );

  // Global exception filter
  app.useGlobalFilters(new HttpExceptionFilter());

  // Global response transform & Tenant Context isolation
  app.useGlobalInterceptors(new TransformInterceptor(), new TenantContextInterceptor());

  const nodeEnv = configService.get<string>('app.nodeEnv') || process.env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';

  // CORS (with origin reflection and 24h preflight caching to prevent browser OPTIONS request flooding)
  const allowedOrigins = [
    'https://app.adhocx.com',
    'https://m.adhocx.com',
    'https://admin.adhocx.com',
    'https://ops.adhocx.com',
    'https://dashboard.adhocx.com',
    'https://corporate.adhocx.com',
    'https://fleet.adhocx.com',
    'https://adhocx.com',
    'https://www.adhocx.com',
    'https://api.adhocx.com',
    ...(!isProd
      ? [
          'http://3.110.42.191',
          'http://localhost:7002',
          'http://localhost:7003',
          'http://localhost:7004',
          'http://localhost:7006',
          'http://localhost:7008',
          'http://localhost:7010',
          'http://localhost:3000',
          'http://localhost:3001',
        ]
      : []),
    ...(configService.get<string[]>('app.corsOrigins') || []),
  ];

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const isHttpsAdhocxSubdomain =
        origin.startsWith('https://') && origin.endsWith('.adhocx.com');
      const isLocalOrLan =
        !isProd &&
        (origin.startsWith('http://localhost:') ||
          origin.startsWith('http://127.0.0.1:') ||
          /^http:\/\/(192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/.test(origin));
      if (
        allowedOrigins.includes(origin) ||
        isHttpsAdhocxSubdomain ||
        origin === 'https://adhocx.com' ||
        isLocalOrLan
      ) {
        return callback(null, true);
      }
      // Unknown browser origins get no CORS headers (the browser then blocks the response).
      // Add extra origins with the CORS_ORIGINS setting (app.corsOrigins). Non-browser clients
      // (mobile apps, servers) send no Origin header and are unaffected.
      return callback(null, false);
    },
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Accept',
      'Cache-Control',
      'cache-control',
      'Pragma',
      'Origin',
      'x-webhook-secret',
      'x-correlation-id',
      'x-requested-with',
      'x-razorpay-signature',
      'x-notification-operation-id',
      'Idempotency-Key',
      'idempotency-key',
    ],
    credentials: true,
    maxAge: 86400,
  });

  // Swagger API documentation (Disabled in production per CERT-In / OWASP API8 guidelines)
  const enableSwagger = configService.get<boolean>('app.enableSwagger') || process.env.ENABLE_SWAGGER === 'true' || !isProd;

  if (enableSwagger) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('AdhocX API')
      .setDescription(
        'AdhocX — Ad-hoc cab aggregator platform API. ' +
        'Connects vendors with drivers for on-demand fleet dispatch.',
      )
      .setVersion('1.0.0')
      .addBearerAuth()
      .addTag('Auth', 'Authentication and OTP verification')
      .addTag('Vendors', 'Vendor profile and requirement management')
      .addTag('Drivers', 'Driver profile, KYC, and availability')
      .addTag('Requirements', 'Cab requirement lifecycle')
      .addTag('Offers', 'Driver offer accept/decline')
      .addTag('Trips', 'Trip lifecycle — arrive, start (OTP), complete, cancel')
      .addTag('Payments', 'Payment tracking')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document, {
      swaggerOptions: {
        persistAuthorization: true,
      },
    });
    logger.log(`📄 Swagger docs enabled at http://localhost:${port}/docs`);
  } else {
    logger.log(`🔒 Swagger docs disabled in production environment (${nodeEnv})`);
  }

  await app.listen(port);

  // Keep idle keep-alive sockets open longer than the load balancer does (AWS ALB idle timeout: 60 s).
  // Node's default (5 s) closes sockets the LB is about to reuse, which surfaces as sporadic
  // connection resets / 502s under load. headersTimeout must exceed keepAliveTimeout.
  const keepAliveMs = Number(process.env.HTTP_KEEP_ALIVE_TIMEOUT_MS) > 0 ? Number(process.env.HTTP_KEEP_ALIVE_TIMEOUT_MS) : 65_000;
  const httpServer = app.getHttpServer();
  httpServer.keepAliveTimeout = keepAliveMs;
  httpServer.headersTimeout = keepAliveMs + 1_000;
  logger.log(`🚀 AdhocX API running on http://localhost:${port}/${apiPrefix}`);
}

bootstrap();
