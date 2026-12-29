/**
 * 업로드 처리 (메모리 버퍼 전용)
 * - 멀티파트 파일은 `part.toBuffer()` 로 메모리에만 읽는다. 디스크·Storage·임시 파일에 쓰지 않는다.
 * - 처리 후 호출부가 `wipeFiles()` 로 버퍼를 0으로 덮어 파기한다.
 */

import type { FastifyRequest } from 'fastify';
import type {} from '@fastify/multipart';
import { AppError } from './errors.js';

export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic'] as const;

export interface UploadedFile {
  field: string;
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

export interface MultipartReadResult {
  files: UploadedFile[];
  fields: Record<string, string>;
}

export interface ReadMultipartOptions {
  /** 허용할 파일 필드 이름 (예: ['images', 'image']) */
  fileFields: string[];
  minFiles: number;
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
}

const MAX_FIELD_VALUE_LENGTH = 500;

/** 메모리에 읽어 둔 이미지 버퍼를 즉시 0으로 덮어 파기한다. */
export function wipeFiles(files: UploadedFile[]): void {
  for (const file of files) {
    try {
      file.buffer.fill(0);
    } catch {
      // 이미 파기된 버퍼 등은 무시
    }
  }
  files.length = 0;
}

export async function readImageMultipart(
  request: FastifyRequest,
  options: ReadMultipartOptions,
): Promise<MultipartReadResult> {
  if (!request.isMultipart()) {
    throw new AppError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'multipart/form-data 요청만 이미지 업로드를 받습니다.',
      null,
    );
  }

  const files: UploadedFile[] = [];
  const fields: Record<string, string> = {};
  let totalBytes = 0;

  try {
    for await (const part of request.parts()) {
      if (part.type === 'file') {
        if (!options.fileFields.includes(part.fieldname)) {
          // 허용되지 않은 파일 필드는 읽지 않고 비워 버린 뒤 오류
          try {
            const drained = await part.toBuffer();
            drained.fill(0);
          } catch {
            // 스트림 정리 실패는 무시
          }
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            `허용되지 않는 파일 필드입니다: ${part.fieldname}`,
            {
              issues: [
                {
                  path: part.fieldname,
                  message: `허용된 파일 필드: ${options.fileFields.join(', ')}`,
                  code: 'custom',
                },
              ],
            },
          );
        }

        let buffer: Buffer;
        try {
          buffer = await part.toBuffer();
        } catch (error) {
          const code = (error as { code?: string }).code;
          if (code === 'FST_REQ_FILE_TOO_LARGE') {
            throw new AppError(
              413,
              'PAYLOAD_TOO_LARGE',
              `이미지 한 장은 ${options.maxFileBytes}바이트를 넘을 수 없습니다.`,
              { max_file_bytes: options.maxFileBytes },
            );
          }
          throw error;
        }

        if (buffer.length === 0) {
          throw new AppError(400, 'VALIDATION_ERROR', '빈 파일은 업로드할 수 없습니다.', {
            issues: [{ path: part.fieldname, message: '빈 파일입니다.', code: 'custom' }],
          });
        }

        totalBytes += buffer.length;
        if (buffer.length > options.maxFileBytes || totalBytes > options.maxTotalBytes) {
          buffer.fill(0);
          throw new AppError(
            413,
            'PAYLOAD_TOO_LARGE',
            `이미지는 파일당 ${options.maxFileBytes}바이트, 전체 ${options.maxTotalBytes}바이트를 넘을 수 없습니다.`,
            { max_file_bytes: options.maxFileBytes, max_total_bytes: options.maxTotalBytes },
          );
        }

        if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(part.mimetype)) {
          buffer.fill(0);
          throw new AppError(
            415,
            'UNSUPPORTED_MEDIA_TYPE',
            `지원하지 않는 이미지 형식입니다: ${part.mimetype}`,
            { accepted_types: [...ACCEPTED_IMAGE_TYPES] },
          );
        }

        files.push({
          field: part.fieldname,
          filename: part.filename ?? 'unknown',
          mimeType: part.mimetype,
          buffer,
        });

        if (files.length > options.maxFiles) {
          throw new AppError(
            422,
            'TOO_MANY_FILES',
            `이미지는 최대 ${options.maxFiles}장까지 올릴 수 있습니다.`,
            { max_files: options.maxFiles },
          );
        }
      } else if (typeof part.value === 'string') {
        if (part.value.length > MAX_FIELD_VALUE_LENGTH) {
          throw new AppError(400, 'VALIDATION_ERROR', `필드 값이 너무 깁니다: ${part.fieldname}`, {
            issues: [
              {
                path: part.fieldname,
                message: `필드 값은 ${MAX_FIELD_VALUE_LENGTH}자 이하여야 합니다.`,
                code: 'custom',
              },
            ],
          });
        }
        fields[part.fieldname] = part.value;
      }
    }
  } catch (error) {
    wipeFiles(files);
    if (error instanceof AppError) throw error;
    const code = (error as { code?: string }).code;
    if (code === 'FST_REQ_FILE_TOO_LARGE' || code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      throw new AppError(
        413,
        'PAYLOAD_TOO_LARGE',
        `이미지 한 장은 ${options.maxFileBytes}바이트를 넘을 수 없습니다.`,
        { max_file_bytes: options.maxFileBytes },
      );
    }
    if (code === 'FST_FILES_LIMIT' || code === 'FST_PARTS_LIMIT') {
      throw new AppError(
        422,
        'TOO_MANY_FILES',
        `이미지는 최대 ${options.maxFiles}장까지 올릴 수 있습니다.`,
        { max_files: options.maxFiles },
      );
    }
    if (code === 'FST_INVALID_MULTIPART_CONTENT_TYPE') {
      throw new AppError(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'multipart/form-data 요청이 필요합니다.',
        null,
      );
    }
    throw error;
  }

  if (files.length < options.minFiles) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `이미지가 최소 ${options.minFiles}장 필요합니다.`,
      {
        issues: [
          {
            path: 'images',
            message: `이미지 파일을 ${options.minFiles}장 이상 올려 주세요.`,
            code: 'custom',
          },
        ],
      },
    );
  }

  return { files, fields };
}
