import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  IsNotEmpty,
} from "class-validator"

export enum NotificationStatus {
  DELIVERED = "delivered",
  FAILED = "failed",
}

export class UpdateNotificationStatusDto {
  @IsUUID()
  user_id: string

  @IsUUID()
  delivery_id: string

  @IsString()
  @IsNotEmpty()
  request_id: string

  @IsEnum(NotificationStatus)
  status: NotificationStatus

  @IsOptional()
  @IsDateString()
  timestamp?: string

  @IsOptional()
  @IsString()
  error?: string
}
