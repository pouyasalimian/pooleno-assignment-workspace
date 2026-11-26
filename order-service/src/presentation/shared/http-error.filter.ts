import {
  ArgumentsHost,
  Catch,
  ConflictException,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { DomainError } from '../../domain/errors/domain-error.js';
import type { PrismaKnownError } from './http-error.types.js';

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      const responseMessage =
        typeof body === 'string'
          ? body
          : (body as { message?: string | string[] }).message;
      message = Array.isArray(responseMessage)
        ? responseMessage.join('; ')
        : (responseMessage ?? exception.message);
    } else if (exception instanceof DomainError) {
      status = HttpStatus.BAD_REQUEST;
      message = exception.message;
    } else if (isPrismaKnownError(exception) && exception.code === 'P2002') {
      status = HttpStatus.CONFLICT;
      message = 'A resource with the same identifier already exists';
    }

    if (
      status === HttpStatus.CONFLICT &&
      !(exception instanceof ConflictException)
    ) {
      message = typeof message === 'string' ? message : 'Conflict';
    }
    response.status(status).json({
      statusCode: status,
      error: status >= 500 ? 'Internal Server Error' : exceptionName(status),
      message,
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }
}

function isPrismaKnownError(value: unknown): value is PrismaKnownError {
  return value instanceof Error && 'code' in value;
}

function exceptionName(status: number): string {
  switch (status) {
    case 400:
      return 'Bad Request';
    case 404:
      return 'Not Found';
    case 409:
      return 'Conflict';
    default:
      return 'Request Error';
  }
}
