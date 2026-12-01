import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { JwtAuthModule } from './auth/jwt-auth.module';
import { ContentModule } from './content/content.module';
import { DbModule } from './db/db.module';
import { HealthModule } from './health/health.module';
import { HeroesModule } from './heroes/heroes.module';
import { PlayerModule } from './player/player.module';

@Module({
  imports: [
    DbModule,
    JwtAuthModule,
    AuthModule.forRoot(),
    ContentModule,
    HeroesModule,
    PlayerModule,
    HealthModule,
  ],
})
export class AppModule {}
