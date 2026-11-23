import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export class SwaggerConfig {
  static configure(app: INestApplication) {
    const options = new DocumentBuilder()
      .setTitle('Pooleno Order Service API')
      .setVersion('v1.0')
      .build();

    const document = SwaggerModule.createDocument(app, options);

    SwaggerModule.setup('/swagger', app, document, {
      customSiteTitle: 'Pooleno Order Service API',
      swaggerOptions: {
        docExpansion: 'none',
        layout: 'BaseLayout',
        tagsSorter: 'alpha',
      },
    });
  }
}
