import express from 'express';
import sanitize from 'sanitize-filename';

import { NotFoundError, ConflictError, PatchTestFailedError, PatchMissingParentError, UnsupportedPatchOpError, InvalidArgumentError } from '../storage/errors.js';
import { getPresetRepo } from '../storage/index.js';
import { PRESET_FOLDER_BY_API_ID } from '../storage/repositories/preset-repo.js';
import { assertSafeRepoName } from '../storage/name-validation.js';

import { getDefaultPresetFile, getDefaultPresets } from './content-manager.js';
import { sendJsonResource, sendResourceReadError } from '../http-resource-cache.js';
import { createImportUrlHandler } from './preset-url-import.js';

export const router = express.Router();

function isValidApiId(apiId) {
    return Object.prototype.hasOwnProperty.call(PRESET_FOLDER_BY_API_ID, apiId);
}

function presetFolderForApiId(apiId, directories) {
    const dirKey = PRESET_FOLDER_BY_API_ID[apiId];
    if (!dirKey) return null;
    return directories[dirKey] ?? null;
}

function mapPatchError(error, response) {
    if (error instanceof PatchTestFailedError || error instanceof PatchMissingParentError) {
        return response.status(409).send({
            error: 'Preset patch test conflict.',
            code: 'patch_test_failed',
            details: String(error?.message || ''),
        });
    }
    if (error instanceof UnsupportedPatchOpError) {
        return response.status(400).send({
            error: 'Invalid preset patch payload.',
            code: 'patch_payload_invalid',
            details: String(error?.message || ''),
        });
    }
    return null;
}

router.get('/list', async function (request, response) {
    const apiId = String(request.query?.apiId || '');
    if (!isValidApiId(apiId)) {
        return sendResourceReadError(response, {
            code: 'invalid_args',
            resource: `preset-list:${apiId}`,
            detail: 'Unknown preset API id.',
            status: 400,
        });
    }
    try {
        const entries = await getPresetRepo().list(request.user.profile.handle, apiId);
        const names = entries
            .map(entry => entry?.key?.name)
            .filter(name => typeof name === 'string' && name.length > 0)
            .sort((a, b) => a.localeCompare(b));
        return sendJsonResource(request, response, {
            resource: `preset-list:${apiId}`,
            value: { names },
        });
    } catch (error) {
        console.error('Error reading preset directory:', error);
        return sendResourceReadError(response, {
            code: 'read_failed',
            resource: `preset-list:${apiId}`,
            detail: 'Failed to read the preset directory.',
            status: 500,
        });
    }
});

router.get('/get', async function (request, response) {
    const apiId = String(request.query?.apiId || '');
    const name = String(request.query?.name || '');
    if (!isValidApiId(apiId) || !name) {
        return sendResourceReadError(response, {
            code: 'invalid_args',
            resource: `preset:${apiId}:${name}`,
            detail: 'Expected an API id and preset name.',
            status: 400,
        });
    }
    try {
        const handle = request.user.profile.handle;
        const result = await getPresetRepo().read(handle, apiId, name);
        if (!result.exists) {
            return sendResourceReadError(response, {
                code: 'not_found',
                resource: `preset:${apiId}:${name}`,
                detail: 'Preset does not exist.',
                status: 404,
            });
        }
        if (!result.valid) {
            return sendResourceReadError(response, {
                code: 'invalid_resource',
                resource: `preset:${apiId}:${name}`,
                detail: result.detail || 'Preset document is not valid JSON.',
                status: 422,
            });
        }
        return sendJsonResource(request, response, {
            resource: `preset:${apiId}:${name}`,
            value: result.value,
            cacheEntry: result.cacheEntry,
        });
    } catch (error) {
        console.error('Error reading preset:', error);
        return sendResourceReadError(response, {
            code: 'read_failed',
            resource: `preset:${apiId}:${name}`,
            detail: 'Failed to read the preset.',
            status: 500,
        });
    }
});

router.post('/save', async function (request, response) {
    const apiId = request.body?.apiId;
    if (!request.body?.preset) {
        return response.sendStatus(400);
    }
    if (!isValidApiId(apiId)) {
        return response.sendStatus(400);
    }
    let name;
    try {
        name = assertSafeRepoName(request.body?.name);
    } catch (err) {
        if (err instanceof InvalidArgumentError) {
            return response.status(400).send({ error: err.message });
        }
        throw err;
    }

    try {
        const handle = request.user.profile.handle;
        await getPresetRepo().save(handle, apiId, name, request.body.preset);
        return response.send({ name });
    } catch (error) {
        console.error('Error saving preset:', error);
        return response.sendStatus(500);
    }
});

router.post('/patch', async function (request, response) {
    try {
        const apiId = request.body?.apiId;
        const name = sanitize(String(request.body?.name || ''));
        const operations = Array.isArray(request.body?.operations)
            ? request.body.operations
            : (request.body?.operation ? [request.body.operation] : []);

        if (!name) {
            return response.status(400).send({ error: 'Preset name is required.' });
        }
        if (!Array.isArray(operations) || operations.length === 0) {
            return response.status(400).send({ error: 'No preset patch operations found. Expected body.operations or body.operation.' });
        }
        if (!isValidApiId(apiId)) {
            return response.sendStatus(400);
        }

        const handle = request.user.profile.handle;
        try {
            await getPresetRepo().patch(handle, apiId, name, operations);
        } catch (error) {
            if (error instanceof NotFoundError) {
                return response.status(404).send({ error: 'Preset file not found.' });
            }
            const mapped = mapPatchError(error, response);
            if (mapped) {
                return mapped;
            }
            throw error;
        }

        return response.send({ result: 'ok', applied: operations.length, name });
    } catch (error) {
        console.error('Error patching preset:', error);
        return response.status(500).send({ error: 'Failed to patch preset.' });
    }
});

router.post('/delete', async function (request, response) {
    const apiId = request.body?.apiId;
    const name = sanitize(String(request.body?.name || ''));
    if (!name) {
        return response.sendStatus(400);
    }
    if (!isValidApiId(apiId)) {
        return response.sendStatus(400);
    }

    try {
        const handle = request.user.profile.handle;
        const repo = getPresetRepo();
        if (!(await repo.exists(handle, apiId, name))) {
            return response.sendStatus(404);
        }
        await repo.delete(handle, apiId, name);
        return response.sendStatus(200);
    } catch (error) {
        console.error('Error deleting preset:', error);
        return response.sendStatus(500);
    }
});

router.post('/restore', function (request, response) {
    try {
        const apiId = request.body.apiId;
        const directories = request.user.directories;
        const name = sanitize(request.body.name);
        const defaultPresets = getDefaultPresets(directories);

        const folder = presetFolderForApiId(apiId, directories);
        const defaultPreset = folder
            ? defaultPresets.find(p => p.name === name && p.folder === folder)
            : null;

        const result = { isDefault: false, preset: {} };

        if (defaultPreset) {
            result.isDefault = true;
            result.preset = getDefaultPresetFile(defaultPreset.filename) || {};
        }

        return response.send(result);
    } catch (error) {
        console.error(error);
        return response.sendStatus(500);
    }
});

router.post('/import-url', createImportUrlHandler());
