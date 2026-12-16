import { BadRequestException, type PipeTransform } from '@nestjs/common';

import { REACTION_TYPES, type ReactionType } from '../artwork.schema';

/** Only the predefined reactions exist; anything else is a 400. */
export class ReactionTypePipe implements PipeTransform<string, ReactionType> {
  transform(value: string): ReactionType {
    if (!(REACTION_TYPES as readonly string[]).includes(value)) {
      throw new BadRequestException({ message: 'Unknown reaction', code: 'validation_failed' });
    }
    return value as ReactionType;
  }
}
