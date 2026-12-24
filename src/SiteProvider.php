<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** A shop without a language plugin: one language, the one of the site. */
final class SiteProvider implements LanguageProvider {
	public function current(): string {
		return $this->default_language();
	}

	public function default_language(): string {
		return strtolower( (string) strtok( get_locale(), '_' ) );
	}

	public function locale( string $language ): string {
		return $language === $this->default_language() ? get_locale() : '';
	}

	public function current_locale(): string {
		return get_locale();
	}

	public function languages(): array {
		return array( $this->default_language() );
	}

	public function names(): array {
		$language = $this->default_language();
		$name     = Editions::language_name( $language, get_locale() );
		return array( $language => '' === $name ? strtoupper( $language ) : $name );
	}

	public function home_url( string $language ): string {
		return home_url( '/' );
	}

	public function page_language( int $page_id ): string {
		return $this->default_language();
	}

	public function localize_url( string $url, string $language ): string {
		return $url;
	}

	public function page_translation( int $page_id, string $language ): int {
		return $language === $this->default_language() ? $page_id : 0;
	}

	public function release_translations(): callable {
		return static function (): void {};
	}
}
