// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ConsentDecisionBody } from '../types/oauth.types'

/** Reads one OAuth request parameter, defaulting to '' when the query string lacks it. */
function readParam(params: URLSearchParams, key: string): string {
  return params.get(key) ?? ''
}

/** Builds the consent POST body; `scope` overrides the URL scope string (the granted scopes on Allow). */
export function buildConsentBody(params: URLSearchParams, approved: boolean, scope = readParam(params, 'scope')): ConsentDecisionBody {
  return {
    response_type: readParam(params, 'response_type'),
    client_id: readParam(params, 'client_id'),
    redirect_uri: readParam(params, 'redirect_uri'),
    scope,
    state: readParam(params, 'state'),
    code_challenge: readParam(params, 'code_challenge'),
    code_challenge_method: readParam(params, 'code_challenge_method'),
    approved,
  }
}
