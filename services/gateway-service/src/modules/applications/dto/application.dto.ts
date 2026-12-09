import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger"
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator"

export class ActivationPublicKeysDto {
  @ApiProperty({
    description: "Client Ed25519 public key in PEM format",
    maxLength: 2048,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  signing_public_key: string

  @ApiProperty({
    description: "Client X25519 public key in PEM format",
    maxLength: 2048,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  encryption_public_key: string

  @ApiPropertyOptional({ default: 900, minimum: 60, maximum: 1800 })
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(60)
  @Max(1800)
  expires_in_seconds?: number
}
export class ActivateApplicationDto {
  @ApiProperty({ description: "Single-use activation token" })
  @IsString()
  @MaxLength(100)
  @Matches(/^act_[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/)
  activation_token: string

  @ApiProperty({
    description: "Base64url Ed25519 signature of the activation message",
  })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{86}$/)
  signature: string
}

/**
 * Payload for registering a new application.
 */
export class RegisterApplicationDto extends ActivationPublicKeysDto {
  @ApiProperty({ example: "Orders application", maxLength: 150 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string
  @ApiPropertyOptional({
    type: "integer",
    minimum: 1,
    maximum: 100000,
    default: 100,
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(100000)
  rate_limit?: number
}

/**
 * Fields an application may update on itself.
 */
export class UpdateApplicationDto {
  @ApiPropertyOptional({ maxLength: 150 })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name?: string
}

/**
 * Fields an operator may update on any application.
 */
export class OperatorUpdateApplicationDto extends UpdateApplicationDto {
  @ApiPropertyOptional()
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  enabled?: boolean
  @ApiPropertyOptional({ type: "integer", minimum: 1, maximum: 100000 })
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(100000)
  rate_limit?: number
}
