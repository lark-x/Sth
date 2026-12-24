import { Type, type Static } from '@sinclair/typebox';

export const strict = { additionalProperties: false } as const;
export const keyPattern = /^(asset|media):([^:\s]{1,128})$/;
export type KeyKind = 'asset' | 'media';
export type ParsedKey = { kind: KeyKind; id: string; key: string };
export type Param = string | number | null;

export const imageKey = Type.String({ pattern: '^(asset|media):[^:\\s]{1,128}$', maxLength: 140 });
export const revision = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
export const nullableText = (maxLength: number) => Type.Union([Type.String({ maxLength }), Type.Null()]);
export const optionalNullableText = (maxLength: number) => Type.Optional(nullableText(maxLength));
export const parameterValue = Type.Union([Type.String(), Type.Number(), Type.Boolean()]);
export const parameters = Type.Record(Type.String(), parameterValue);
export const expectedRevisions = Type.Optional(Type.Record(Type.String(), revision));

export const usage = Type.Object({
  projectId: Type.String({ minLength: 1, maxLength: 128 }),
  title: Type.String({ minLength: 1, maxLength: 300 }),
  kind: Type.Union([Type.Literal('illustration'), Type.Literal('reference')]),
  href: Type.Optional(Type.String()),
}, strict);

export const galleryItem = Type.Object({
  key: imageKey,
  kind: Type.Union([Type.Literal('asset'), Type.Literal('media')]),
  origin: Type.Union([Type.Literal('imported'), Type.Literal('generated')]),
  assetId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
  mediaId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
  name: Type.Optional(Type.String()),
  contentType: Type.String({ minLength: 1, maxLength: 100 }),
  byteLength: Type.Integer({ minimum: 1 }),
  sha256: Type.String({ minLength: 1, maxLength: 128 }),
  contentHref: Type.String({ minLength: 1 }),
  href: Type.String({ minLength: 1 }),
  createdAt: Type.Union([Type.String(), Type.Null()]),
  width: Type.Optional(Type.Integer({ minimum: 1 })),
  height: Type.Optional(Type.Integer({ minimum: 1 })),
  favorite: Type.Boolean(),
  deletedAt: Type.Union([Type.String(), Type.Null()]),
  revision,
  albumIds: Type.Array(Type.String({ minLength: 1, maxLength: 128 })),
  usages: Type.Array(usage),
  parentKey: Type.Optional(imageKey),
  prompt: Type.Optional(Type.String()),
  service: Type.Optional(Type.String()),
  method: Type.Optional(Type.String()),
  groupId: Type.Optional(Type.String()),
  parameters: Type.Optional(parameters),
  sourceText: Type.Optional(Type.String()),
}, strict);

export const album = Type.Object({
  albumId: Type.String({ minLength: 1, maxLength: 128 }),
  name: Type.String({ minLength: 1, maxLength: 80 }),
  itemCount: Type.Integer({ minimum: 0 }),
  coverHref: Type.Optional(Type.String({ minLength: 1 })),
  createdAt: Type.String(),
  updatedAt: Type.String(),
  revision,
}, strict);

export type GalleryItem = Static<typeof galleryItem>;
export type Album = Static<typeof album>;
export type Usage = Static<typeof usage>;

export interface SourceRow {
  imageKey: string | null;
  kind: KeyKind | null;
  assetId: string | null;
  mediaId: string | null;
  name: string | null;
  contentType: string | null;
  byteLength: number | null;
  sha256: string | null;
  sourceOrder: number | null;
  width: number | null;
  height: number | null;
  sourceCreatedAt: string | null;
  projectId: string | null;
  projectTitle: string | null;
  parentKey: string | null;
  prompt: string | null;
  service: string | null;
  method: string | null;
  groupId: string | null;
  parametersJson: string | null;
  sourceText: string | null;
  createdAt: string | null;
  favorite: number | null;
  deletedAt: string | null;
  revision: number | null;
}

export interface AlbumRow {
  albumId: string;
  name: string;
  itemCount: number;
  coverKey: string | null;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export const galleryDDL = `
CREATE TABLE IF NOT EXISTS gallery_images (
  image_key TEXT PRIMARY KEY,
  parent_key TEXT,
  prompt TEXT,
  service TEXT,
  method TEXT,
  group_id TEXT,
  parameters_json TEXT,
  source_text TEXT,
  created_at TEXT,
  favorite INTEGER NOT NULL DEFAULT 0 CHECK(favorite IN (0,1)),
  deleted_at TEXT,
  revision INTEGER NOT NULL DEFAULT 0 CHECK(revision >= 0),
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS gallery_images_by_created ON gallery_images(created_at DESC);
CREATE INDEX IF NOT EXISTS gallery_images_by_parent ON gallery_images(parent_key);
CREATE INDEX IF NOT EXISTS gallery_images_by_group ON gallery_images(group_id);
CREATE INDEX IF NOT EXISTS gallery_images_by_deleted ON gallery_images(deleted_at);
CREATE TABLE IF NOT EXISTS gallery_albums (
  album_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0 CHECK(revision >= 0)
) STRICT;
CREATE TABLE IF NOT EXISTS gallery_album_images (
  album_id TEXT NOT NULL REFERENCES gallery_albums(album_id) ON DELETE CASCADE,
  image_key TEXT NOT NULL,
  added_at TEXT NOT NULL,
  PRIMARY KEY(album_id, image_key)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS gallery_album_images_by_image ON gallery_album_images(image_key);
`;
