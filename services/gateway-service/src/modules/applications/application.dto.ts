import { Type } from "class-transformer"
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  ValidateIf,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator"
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger"
import type { KeyRole } from "@dns/shared/application/contracts"
/**
 * Payload for registering a new application.
 */
export class RegisterApplicationDto {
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
/**
 * Payload for issuing an application key.
 */
export class IssueKeyDto {
  @ApiPropertyOptional({
    enum: ["management", "delivery"],
    default: "delivery",
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(["management", "delivery"])
  role?: KeyRole
}
/**
 * Common limit and offset query parameters.
 */
export class PaginationDto {
  @ApiPropertyOptional({
    type: "integer",
    minimum: 1,
    maximum: 100,
    default: 25,
  })
  @Type(() => Number)
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 25
  @ApiPropertyOptional({ type: "integer", minimum: 0, default: 0 })
  @Type(() => Number)
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  offset = 0
}
/**
 * Notification list filters in addition to pagination.
 */
export class NotificationListDto extends PaginationDto {
  @ApiPropertyOptional({
    enum: ["queued", "processing", "sent", "partially_sent", "failed"],
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(["queued", "processing", "sent", "partially_sent", "failed"])
  status?: string
  @ApiPropertyOptional({ enum: ["email", "push"] })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(["email", "push"])
  notification_type?: string
}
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
