import { createContext } from 'react';

/**
 * Asset ids `TopicNode` draws as missing whatever their loading state (the PNG export: images that did not load in
 * time get the missing-image placeholder rather than an empty box).
 */
export const MissingTopicImagesContext = createContext<ReadonlySet<string>>(new Set());
