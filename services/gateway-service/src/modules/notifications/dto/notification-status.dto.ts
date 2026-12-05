import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger"
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from "class-validator"

export enum NotificationStatus {
  DELIVERED = "delivered",
  FAILED = "failed",
}

export class UpdateNotificationStatusDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  user_id: string

  @ApiProperty({
    format: "uuid",
    description: "Delivery ID supplied in the queued worker message",
  })
  @IsUUID()
  delivery_id: string

  @ApiProperty({ example: "welcome-001" })
  @IsString()
  @IsNotEmpty()
  request_id: string

  @ApiProperty({ enum: NotificationStatus })
  @IsEnum(NotificationStatus)
  status: NotificationStatus

  @ApiPropertyOptional({ format: "date-time" })
  @IsOptional()
  @IsDateString()
  timestamp?: string

  @ApiPropertyOptional({ description: "Provider error when delivery failed" })
  @IsOptional()
  @IsString()
  error?: string
}
