#!/usr/bin/env bun
/**
 * Legacy entry point — Featured Directory badges are now generated per category.
 *
 * Prefer:
 *   bun scripts/generate-featured-directory-badges.mjs
 *
 * This wrapper calls the new generator so existing docs/scripts keep working.
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'generate-featured-directory-badges.mjs')

console.log('Delegating to generate-featured-directory-badges.mjs …')
const child = spawn(process.execPath, [script], { stdio: 'inherit' })
child.on('exit', (code) => process.exit(code ?? 1))
