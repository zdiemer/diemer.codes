import { defineCollection, z } from 'astro:content';
import { glob, file } from 'astro/loaders';

const posts = defineCollection({
  loader: glob({ pattern: ['**/[^_]*.md', '!README.md'], base: './content/posts' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    description: z.string().optional(),
    draft: z.boolean().default(false),
  }),
});

const projects = defineCollection({
  loader: file('src/data/projects.json'),
  schema: z.object({
    id: z.string(),
    /** featured ones are on the home page, in this file's order */
    group: z.enum(['featured', 'cooking', 'sites', 'more', 'college']),
    status: z.enum(['running', 'shipped', 'building']).optional(),
    description: z.string(),
    site: z.string().url().optional(),
    repo: z.string().url().optional(),
    /** the source is not public: shows a lock where the GitHub link would be */
    private: z.boolean().default(false),
    /** 640x480, shown in the window that follows the mouse */
    image: z.string().optional(),
  }),
});

export const collections = { posts, projects };
