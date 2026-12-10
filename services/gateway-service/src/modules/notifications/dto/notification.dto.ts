import { Type } from "class-transformer"
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator"
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger"
export enum NotificationType {
  EMAIL = "email",
  PUSH = "push",
}

export class RecipientDto {
  @ApiPropertyOptional({ format: "email" })
  @IsOptional()
  @IsEmail()
  email?: string
  @ApiPropertyOptional({ type: [String], minItems: 1, maxItems: 100 })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(4096, { each: true })
  push_tokens?: string[]
}
export class CreateNotificationDto {
  @ApiProperty({ enum: NotificationType })
  @IsEnum(NotificationType)
  notification_type: NotificationType
  @ApiPropertyOptional({
    example: "Orders <notifications@example.com>",
    description: "Required for email notifications. Omit for push.",
    maxLength: 320,
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsEmail({ allow_display_name: true })
  @MaxLength(320)
  @Matches(/^(?:"(?:[^"\\\r\n]|\\[^\r\n])*"|[^",:;\r\n])+$/u, {
    message: "from must contain a single sender mailbox",
  })
  from?: string
  @ApiProperty({
    type: RecipientDto,
    description:
      "Supply email for email notifications, or up to 100 unique push_tokens for push notifications",
  })
  @ValidateNested()
  @Type(() => RecipientDto)
  @IsObject()
  recipient: RecipientDto
  @ApiProperty({ example: "order_confirmation", maxLength: 150 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  template_code: string
  @ApiPropertyOptional({
    minimum: 1,
    type: "integer",
    description: "Omit to pin the latest version at acceptance",
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  template_version?: number
  @ApiProperty({
    type: "object",
    additionalProperties: { type: "string" },
    example: { name: "Ada" },
  })
  @IsObject()
  variables: Record<string, string>
  @ApiProperty({
    maxLength: 200,
    example: "order-123",
    description:
      "Idempotency key scoped to application and channel; different payloads with the same key return 409",
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  request_id: string
  @ApiPropertyOptional({ type: "integer", minimum: 0, maximum: 10 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10)
  priority?: number
}
