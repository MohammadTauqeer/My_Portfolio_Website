import fs from 'fs';
import path from 'path';

const projectRoot = path.resolve(process.cwd());
const distDir = process.env.NEXT_DIST_DIR || '.next';
const targetDir = path.resolve(projectRoot, distDir);

// Ensure we only clean a subdirectory inside the project root.
if (targetDir.startsWith(projectRoot + path.sep)) {
  try {
    fs.rmSync(targetDir, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  } catch (error) {
    console.warn(
      `[clean-dev] Warning: could not fully clean "${distDir}": ${error?.message || error}`
    );
  }
}
