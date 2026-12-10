import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"

test(
  "PostgreSQL template migrations, versioning and tenant isolation",
  {
    skip: !process.env.TEST_TEMPLATE_SERVICE_DB,
  },
  async () => {
    process.env.TEMPLATE_SERVICE_DB = process.env.TEST_TEMPLATE_SERVICE_DB
    // Use compiled entities so TypeORM receives TypeScript's decorator metadata.
    const { TemplateDataSource: db } = await import(
      "../../dist/infrastructure/database/datasource.js"
    )
    const { db_init } = await import(
      "../../dist/infrastructure/database/lifecycle.js"
    )
    const { create_template, find_template, delete_template } = await import(
      "../../dist/modules/templates/template.repository.js"
    )
    const { Template } = await import(
      "../../dist/modules/templates/template.entity.js"
    )
    const app = randomUUID(),
      other = randomUUID()
    await db_init()
    try {
      assert.deepEqual(await db.runMigrations(), [])
      const first = await create_template(app, {
        name: "welcome",
        type: "EMAIL",
        subject: "Welcome",
        body: "Hello {{name}}",
        metadata: { nested: { count: 3 } },
      })
      assert.equal(first.version, 1)
      assert.ok(first.created_at instanceof Date)
      const second = await create_template(app, {
        name: "welcome",
        type: "EMAIL",
        subject: "Updated",
        body: "Hi {{name}}",
      })
      assert.equal(second.version, 2)
      assert.equal((await find_template(app, "welcome", "EMAIL")).id, second.id)
      assert.deepEqual(
        (await find_template(app, "welcome", "EMAIL", 1)).metadata,
        { nested: { count: 3 } },
      )
      await assert.rejects(
        find_template(other, "welcome", "EMAIL"),
        e => e.status_code === 404,
      )
      await assert.rejects(
        delete_template(other, first.id),
        e => e.status_code === 404,
      )
      await assert.rejects(
        db.getRepository(Template).save({
          id: randomUUID(),
          application_id: app,
          name: "welcome",
          type: "EMAIL",
          subject: "Duplicate",
          body: "Body",
          version: 1,
        }),
        e => e.code === "23505",
      )
      await delete_template(app, first.id)
      await assert.rejects(
        find_template(app, "welcome", "EMAIL", 1),
        e => e.status_code === 404,
      )
    } finally {
      await db.getRepository(Template).delete({ application_id: app })
      await db.destroy()
    }
  },
)
