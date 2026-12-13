import { Catch, HttpStatus, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  SaveDocumentInvalidError,
  SaveFormatUnsupportedError,
} from '@hexoflat/engine/world/save-document-error';

@Catch(SaveFormatUnsupportedError, SaveDocumentInvalidError)
export class SaveDocumentFilter implements ExceptionFilter {
  catch(error: SaveFormatUnsupportedError | SaveDocumentInvalidError, host: ArgumentsHost): void {
    const status =
      error instanceof SaveFormatUnsupportedError
        ? HttpStatus.CONFLICT
        : HttpStatus.INTERNAL_SERVER_ERROR;
    host.switchToHttp().getResponse<FastifyReply>().status(status).send({ code: error.code });
  }
}
