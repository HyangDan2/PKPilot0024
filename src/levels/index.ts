import { LevelManager } from '../engine/LevelManager';
import { level01 } from './level01';
import { level02 } from './level02';

export const levels = [level01, level02];
export const levelManager = new LevelManager(levels);
export { level01, level02 };
