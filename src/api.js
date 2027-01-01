/**
 * REST helpers.
 */
import apiFetch from '@wordpress/api-fetch';
import { __, sprintf } from '@wordpress/i18n';

export const config = window.packvaultData || {};

const NS = '/packvault/v1';

/**
 * Whether to use index.php?rest_route=… instead of /wp-json/….
 *
 * Switched on by loadStatus() when the pretty address does not return JSON,
 * e.g. because the server's rewrite rules are missing.
 */
let usePlainUrl = false;

const plainUrl = ( path ) =>
	config.plainRestUrl + path.replace( '?', '&' );

/**
 * Cookie + nonce authenticated request (admins).
 *
 * @param {string} path    Route path below the namespace.
 * @param {Object} options apiFetch options.
 * @return {Promise<any>} Response.
 */
export const api = ( path, options = {} ) =>
	apiFetch( {
		...( usePlainUrl ? { url: plainUrl( path ) } : { path: NS + path } ),
		...options,
	} );

/**
 * Load the dashboard status, falling back to the plain REST address.
 *
 * This is always the first request, and it is a safe one to repeat, so it
 * decides which address every later request uses.
 *
 * @return {Promise<Object>} Status.
 */
export const loadStatus = async () => {
	try {
		return await api( '/status' );
	} catch ( e ) {
		if ( e.code !== 'invalid_json' || ! config.plainRestUrl ) {
			throw e;
		}
	}

	// With parse: false, apiFetch throws the Response itself on HTTP errors.
	const response = await apiFetch( {
		url: plainUrl( '/status' ),
		parse: false,
	} ).catch( ( e ) => {
		if ( e instanceof window.Response ) {
			return e;
		}
		throw e;
	} );
	const text = await response.text();
	let body = null;
	try {
		body = JSON.parse( text );
	} catch ( e ) {
		body = null;
	}

	if ( response.ok && body ) {
		usePlainUrl = true;
		return body;
	}
	if ( body && body.message ) {
		throw new Error( body.message );
	}

	const error = new Error(
		sprintf(
			/* translators: %d: HTTP status code */
			__(
				'The WordPress REST API did not return valid data (HTTP status %d). A security plugin, firewall, or PHP error on this site may be interfering.',
				'pack-vault'
			),
			response.status
		)
	);
	error.details = text.trim().slice( 0, 500 );
	throw error;
};

/**
 * Token-authenticated job request.
 *
 * Sent without cookies on purpose: a restore swaps the database (and with it
 * the login session), so job calls authenticate with the job's secret token.
 *
 * @param {Object} job    Job with id + token.
 * @param {string} action '' (status), 'run' or 'cancel'.
 * @return {Promise<Object>} Job.
 */
export const jobRequest = async ( job, action = '' ) => {
	const url =
		( usePlainUrl
			? config.plainRestUrl
			: config.restUrl.replace( /\/$/, '' ) ) +
		'/jobs/' +
		job.id +
		( action ? '/' + action : '' );
	const response = await window.fetch( url, {
		method: action ? 'POST' : 'GET',
		credentials: 'omit',
		headers: { 'X-Packvault-Token': job.token, Accept: 'application/json' },
	} );
	let body = null;
	try {
		body = await response.json();
	} catch ( e ) {
		body = null;
	}
	if ( ! response.ok || ! body ) {
		const error = new Error(
			( body && body.message ) ||
				__( 'The server did not respond as expected.', 'pack-vault' )
		);
		error.status = response.status;
		error.fatal = response.status === 400 || response.status === 403;
		throw error;
	}
	return body;
};

export const sleep = ( ms ) =>
	new Promise( ( resolve ) => setTimeout( resolve, ms ) );
