import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';

@Catch()
export class MockApiErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const status = exception instanceof HttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;
    const body = exception instanceof HttpException ? exception.getResponse() : undefined;
    const exceptionMessage = typeof body === 'string'
      ? body
      : (body as { message?: string | string[] } | undefined)?.message;
    const message = Array.isArray(exceptionMessage)
      ? exceptionMessage.join('; ')
      : exceptionMessage ?? 'Internal server error';
    response.status(status).json({
      statusCode: status,
      error: errorName(status),
      message,
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }
}

function errorName(status: number): string {
  switch (status) {
    case 400: return 'Bad Request';
    case 409: return 'Conflict';
    case 422: return 'Unprocessable Entity';
    case 503: return 'Service Unavailable';
    default: return status >= 500 ? 'Internal Server Error' : 'Request Error';
  }
}
