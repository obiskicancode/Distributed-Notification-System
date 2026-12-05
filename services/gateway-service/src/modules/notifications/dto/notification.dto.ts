import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  Max,
  MaxLength,
} from "class-validator"
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger"

export enum NotificationType {
  EMAIL = "email",
  PUSH = "push",
}

export class CreateNotificationDto {
  @ApiProperty({ enum: NotificationType, example: "email" })
  @IsEnum(NotificationType)
  @IsNotEmpty()
  notification_type: NotificationType

  @ApiProperty({
    format: "uuid",
    description: "Must match the authenticated user for client requests",
  })
  @IsUUID()
  @IsNotEmpty()
  user_id: string

  @ApiProperty({
    example: "welcome",
    description: "Template name used by the template service",
  })
  @IsString()
  @IsNotEmpty()
  template_code: string

  @ApiProperty({
    type: "object",
    additionalProperties: { type: "string" },
    example: { name: "Ada" },
  })
  @IsObject()
  @IsNotEmpty()
  variables: Record<string, string>

  @ApiProperty({
    maxLength: 200,
    example: "welcome-001",
    description:
      "Idempotency key scoped to user and notification type; records expire after 24 hours",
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
