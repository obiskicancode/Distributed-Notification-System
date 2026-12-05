import type { MigrationInterface, QueryRunner } from "typeorm"
/**
 * Creates the application-scoped template table.
 */
export class ApplicationTemplates1760000000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS application_templates (
      id CHAR(36) PRIMARY KEY, application_id CHAR(36) NOT NULL, name VARCHAR(150) NOT NULL,
      type ENUM('EMAIL','PUSH') NOT NULL, subject VARCHAR(255) NOT NULL, body TEXT NOT NULL,
      image_url VARCHAR(2048) NULL, action_url VARCHAR(2048) NULL, metadata JSON NULL, version INT NOT NULL,
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      UNIQUE KEY application_template_version (application_id,name,type,version),
      INDEX application_template_lookup (application_id,name,type))`)
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("DROP TABLE application_templates")
  }
}
