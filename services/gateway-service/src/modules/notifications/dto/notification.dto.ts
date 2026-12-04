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

export enum NotificationType {
  EMAIL = "email",
  PUSH = "push",
}

export class CreateNotificationDto {
  @IsEnum(NotificationType)
  @IsNotEmpty()
  notification_type: NotificationType

  @IsUUID()
  @IsNotEmpty()
  user_id: string

  @IsString()
  @IsNotEmpty()
  template_code: string

  @IsObject()
  @IsNotEmpty()
  variables: Record<string, string>

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  request_id: string

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10)
  priority?: number
}
