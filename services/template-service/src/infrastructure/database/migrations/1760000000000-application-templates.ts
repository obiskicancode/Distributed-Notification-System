import type { MigrationInterface, QueryRunner } from "typeorm"
/** Creates the application-scoped template table. */
export class ApplicationTemplates1760000000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS application_templates (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), application_id UUID NOT NULL, name VARCHAR(150) NOT NULL,
      type VARCHAR(5) NOT NULL DEFAULT 'EMAIL' CHECK (type IN ('EMAIL','PUSH')),
      subject VARCHAR(255) NOT NULL, body TEXT NOT NULL,
      image_url VARCHAR(2048) NULL, action_url VARCHAR(2048) NULL, metadata JSONB NULL,
      version INT NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      CONSTRAINT application_template_version UNIQUE (application_id,name,type,version))`)
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS application_template_lookup
      ON application_templates (application_id,name,type)`)
    await queryRunner.query(`CREATE OR REPLACE FUNCTION set_template_updated_at() RETURNS trigger AS $$
      BEGIN NEW.updated_at = clock_timestamp(); RETURN NEW; END;
      $$ LANGUAGE plpgsql`)
    await queryRunner.query(`CREATE OR REPLACE TRIGGER application_templates_updated_at
      BEFORE UPDATE ON application_templates FOR EACH ROW EXECUTE FUNCTION set_template_updated_at()`)
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("DROP TABLE application_templates")
    await queryRunner.query("DROP FUNCTION set_template_updated_at()")
  }
}
