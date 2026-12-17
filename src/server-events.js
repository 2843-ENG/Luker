import EventEmitter from 'node:events';
import process from 'node:process';

/**
 * @typedef {import('../index').ServerEventMap} ServerEventMap
 * @type {EventEmitter<ServerEventMap>} The default event source.
 */
export const serverEvents = new EventEmitter();
process.serverEvents = serverEvents;
export default serverEvents;

/**
 * @enum {string}
 * @readonly
 */
export const EVENT_NAMES = Object.freeze({
    /**
     * Emitted when the server has started.
     */
    SERVER_STARTED: 'server-started',
    /**
     * Emitted when a backend generation job starts (or restarts on retry).
     */
    GENERATION_STARTED: 'generation-started',
    /**
     * Emitted when a backend generation job finishes successfully.
     */
    GENERATION_SUCCEEDED: 'generation-succeeded',
    /**
     * Emitted when a backend generation job fails (user aborts are excluded).
     */
    GENERATION_FAILED: 'generation-failed',
});
