import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from "class-validator"
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger"
import { NotificationType } from "./notification.dto"
export class ClaimDeliveryDto {
  @ApiProperty({ enum: NotificationType })
  @IsEnum(NotificationType)
  notification_type: NotificationType
  @ApiProperty({ format: "uuid" }) @IsUUID() delivery_id: string
}
export class CompleteDeliveryDto {
  @ApiProperty({ format: "uuid" }) @IsUUID() delivery_id: string
  @ApiProperty({ format: "uuid" }) @IsUUID() attempt_id: string
  @ApiProperty({ minimum: 0, maximum: 100, type: "integer" })
  @IsInt()
  @Min(0)
  @Max(100)
  accepted: number
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  failed_tokens?: string[]
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  error?: string
}
export class WebhookResultDto {
  @ApiPropertyOptional({ type: "integer", minimum: 1, default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  generation?: number

  @ApiProperty({ minimum: 1, maximum: 8, type: "integer" })
  @IsInt()
  @Min(1)
  @Max(8)
  attempt: number
  @ApiProperty() @IsBoolean() success: boolean
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  error?: string
}
