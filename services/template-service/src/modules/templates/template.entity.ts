import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from "typeorm"

/**
 * Supported template channels.
 */
export enum TemplateType {
  EMAIL = "EMAIL",
  PUSH = "PUSH",
}

/**
 * Immutable, versioned notification template owned by an application.
 */
@Entity("application_templates")
@Unique(["application_id", "name", "version", "type"])
@Index(["application_id", "name", "type"])
export class Template {
  @PrimaryGeneratedColumn("uuid")
  id: string

  @Column({ type: "char", length: 36 })
  application_id: string

  @Column({ type: "varchar", length: 150 })
  name: string

  @Column({
    type: "enum",
    enum: TemplateType,
    default: TemplateType.EMAIL,
  })
  type: TemplateType

  @Column({ type: "varchar", nullable: false })
  subject: string

  @Column({ type: "text", nullable: false })
  body: string

  @Column({ type: "varchar", nullable: true })
  image_url: string

  @Column({ type: "varchar", nullable: true })
  action_url: string

  @Column({ type: "json", nullable: true })
  metadata: Record<string, any>

  @Column({ type: "int", nullable: false, default: 1 })
  version: number

  @CreateDateColumn()
  created_at: Date

  @UpdateDateColumn()
  updated_at: Date
}
