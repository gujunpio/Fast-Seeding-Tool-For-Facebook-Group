-- Add AES-256-GCM encrypted password column for member accounts so Admin can inspect updated member passwords securely
ALTER TABLE users ADD COLUMN encrypted_password TEXT NOT NULL DEFAULT '';
