<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

interface LanguageProvider {
	/** Language forced on the running code, else of this request, or an empty string while none is known. */
	public function current(): string;

	public function default_language(): string;

	/** WordPress locale of a language, or an empty string. */
	public function locale( string $language ): string;

	/** WordPress locale of the current language, or an empty string. */
	public function current_locale(): string;

	/** @return string[] Language slugs, including the default one. */
	public function languages(): array;

	/** @return array<string, string> Language name per language slug. */
	public function names(): array;

	/** Front page of a language. */
	public function home_url( string $language ): string;

	/** Language of a page, or an empty string. */
	public function page_language( int $page_id ): string;

	/** The same address in another language. Expects an address of the default language. */
	public function localize_url( string $url, string $language ): string;

	/** ID of the published page that translates the given page, or 0. */
	public function page_translation( int $page_id, string $language ): int;

	/**
	 * Stops the language plugin from replacing translations by the request they are loaded in,
	 * so that a switched locale stays switched.
	 *
	 * @return callable():void Puts it back.
	 */
	public function release_translations(): callable;
}
