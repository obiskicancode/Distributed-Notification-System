import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator"
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger"

/**
 * SMTP configuration supplied by an application.
 */
export class EmailConfigurationDto {
  @ApiProperty({ example: "smtp.example.com" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  host: string
  @ApiProperty({ type: "integer", minimum: 1, maximum: 65535, example: 587 })
  @IsInt()
  @Min(1)
  @Max(65535)
  port: number
  @ApiProperty({ example: false }) @IsBoolean() secure: boolean
  @ApiPropertyOptional({
    description:
      "Defaults to true when secure is false; production requires TLS",
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  require_tls?: boolean
  @ApiPropertyOptional()
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(8192)
  user?: string
  @ApiPropertyOptional({ format: "password", writeOnly: true })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(8192)
  password?: string
  @ApiProperty({ example: "Orders <notifications@example.com>" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(320)
  from: string
}

/**
 * Firebase service account configuration supplied by an application.
 */
export class PushConfigurationDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) project_id: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(320) client_email: string
  @ApiProperty({
    format: "password",
    writeOnly: true,
    description: "Firebase service account PEM private key",
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(16384)
  private_key: string
}

/**
 * Webhook destination and optional signing secret.
 */
export class WebhookConfigurationDto {
  @ApiProperty({
    example: "https://your-app.example.com/webhooks/notifications",
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  url: string
  @ApiPropertyOptional({
    format: "password",
    writeOnly: true,
    minLength: 32,
    maxLength: 200,
    description:
      "Omit to generate a new secret, returned once in this response",
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(200)
  secret?: string
}
