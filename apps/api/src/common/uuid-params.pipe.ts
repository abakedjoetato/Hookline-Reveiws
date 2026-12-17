import { ArgumentMetadata, BadRequestException, Injectable, PipeTransform } from "@nestjs/common";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Route params that hold a database id: `id`, `entryId`, `userId`, ... */
export function isIdParamName(name: string | undefined): boolean {
  return Boolean(name) && (name === "id" || /^[a-z][A-Za-z]*Id$/.test(name!));
}

/**
 * Every id in the database is a UUID. Without this check a malformed id in
 * the URL (a typo, a bot probing /live-sessions/abc) reached Postgres and came
 * back as a 500. This turns it into a plain 400 before any query runs.
 * Registered globally in main.ts; only looks at route params named like ids.
 */
@Injectable()
export class UuidParamsPipe implements PipeTransform {
  transform(value: unknown, metadata: ArgumentMetadata) {
    if (metadata.type !== "param" || !isIdParamName(metadata.data)) return value;
    if (typeof value !== "string" || !UUID.test(value)) {
      throw new BadRequestException(`Invalid ${metadata.data}`);
    }
    return value;
  }
}
