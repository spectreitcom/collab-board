import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

const MAX_REPORTED_ISSUES = 20;

/**
 * Validates a request part against a shared `@board/contracts` schema — used where the contract is a discriminated
 * union that class-validator DTOs cannot express. Failures become `400 VALIDATION_FAILED` with details.
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: z.ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new BadRequestException(
      result.error.issues.slice(0, MAX_REPORTED_ISSUES).map((issue) => {
        const path = issue.path.join('.');
        return path ? `${path}: ${issue.message}` : issue.message;
      }),
    );
  }
}
