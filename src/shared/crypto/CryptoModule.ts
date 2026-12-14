import { Global, Module } from '@nestjs/common';
import { SecretBox } from './SecretBox';

@Global()
@Module({
  providers: [SecretBox],
  exports: [SecretBox],
})
export class CryptoModule {}
