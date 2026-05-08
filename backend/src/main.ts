import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { from, map, mergeMap, Observable } from 'rxjs';
import { AppModule } from './app.module';
import { BrowserStreamGateway } from './browser-stream/browser-stream.gateway';

const port: number = Number.parseInt(process.env.PORT ?? '3000', 10);

function bootstrap(): Observable<NestExpressApplication> {
  return from(NestFactory.create<NestExpressApplication>(AppModule)).pipe(
    mergeMap((app: NestExpressApplication): Observable<NestExpressApplication> => {
      app.setGlobalPrefix('api');
      app.useBodyParser('json', { limit: '15mb' });
      app.useBodyParser('urlencoded', { extended: true, limit: '15mb' });
      app.enableShutdownHooks();
      app.enableCors({
        origin: ['http://localhost:4200', 'http://127.0.0.1:4200']
      });

      const swaggerConfig = new DocumentBuilder()
        .setTitle('Browser Control API')
        .setDescription('Local backend API for Browser Control.')
        .setVersion('0.1.0')
        .build();

      const document = SwaggerModule.createDocument(app, swaggerConfig);
      SwaggerModule.setup('api/docs', app, document);
      app.get(BrowserStreamGateway).bind(app.getHttpServer());

      return from(app.listen(port)).pipe(map((): NestExpressApplication => app));
    })
  );
}

bootstrap().subscribe({
  next: (): void => {
    console.log(`Backend listening on http://localhost:${String(port)}/api`);
  },
  error: (error: Error): void => {
    console.error(error.message);
    process.exitCode = 1;
  }
});
