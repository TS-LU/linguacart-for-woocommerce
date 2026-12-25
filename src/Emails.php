<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Emails to customers have the language of their order, whoever or whatever sends them. Emails to
 * the shop have the default language, also while a customer is checking out in another one.
 */
final class Emails {
	/** Language an order was placed in, also used for the account of a customer. */
	public const META = '_linguacart_language';

	/**
	 * Emails between setup and restore, innermost last. "site" tells whether WooCommerce switched to
	 * the locale of the site before this class switched to the language of the email.
	 *
	 * @var array<int, array{id: int, forced: bool, switches: int, site: ?bool}>
	 */
	private array $open = array();

	/** @var array<int, array{key: string, depth: int}> How many emails were open when a job began. */
	private array $marks = array();

	public function __construct( private LanguageProvider $provider, private ShopTexts $texts, private Pickup $pickup ) {}

	public function register(): void {
		add_filter( 'woocommerce_allow_switching_email_locale', array( $this, 'open' ), 1, 2 );
		add_filter( 'woocommerce_allow_restoring_email_locale', array( $this, 'close' ), 1, 2 );
		add_action( 'woocommerce_email', array( $this, 'watch' ), 100 );
		add_filter( 'woocommerce_email_footer_text', array( $this, 'footer' ), 1 );

		add_filter( 'woocommerce_order_item_get_name', array( $this, 'item_name' ), 20, 2 );
		add_filter( 'woocommerce_order_item_get_method_title', array( $this, 'method_title' ), 20, 2 );
		add_filter( 'woocommerce_order_item_get_pickup_location', fn( $text, $item = null ) => $this->pickup_text( $text, $item, 'name' ), 20, 2 );
		add_filter( 'woocommerce_order_item_get_pickup_details', fn( $text, $item = null ) => $this->pickup_text( $text, $item, 'details' ), 20, 2 );
		add_filter( 'woocommerce_order_get_payment_method_title', array( $this, 'payment_title' ), 20, 2 );

		// Stock warnings go to the shop and are not WooCommerce email objects.
		foreach ( array( 'woocommerce_low_stock', 'woocommerce_no_stock', 'woocommerce_product_on_backorder' ) as $action ) {
			add_action( $action, array( $this, 'enter_default' ), 1 );
			add_action( $action, array( Language::class, 'leave' ), 999 );
		}

		// WooCommerce and Action Scheduler go on after an email that threw an exception.
		add_filter( 'woocommerce_email_actions', array( $this, 'guard_actions' ), PHP_INT_MAX );
		add_action( 'action_scheduler_before_execute', fn() => $this->mark( 'job' ), 1, 0 );
		add_action( 'action_scheduler_after_execute', fn() => $this->sweep( 'job' ), 1, 0 );
		add_action( 'action_scheduler_failed_execution', fn() => $this->sweep( 'job' ), 1, 0 );

		add_action( 'user_register', array( $this, 'remember_user' ) );
	}

	/** Language of an order, the default language where none was stored. */
	public function order_language( \WC_Abstract_Order $order ): string {
		if ( $order instanceof \WC_Order_Refund ) {
			$parent = wc_get_order( $order->get_parent_id() );
			$order  = $parent ? $parent : $order;
		}
		return $this->known( (string) $order->get_meta( self::META ) );
	}

	/** Filters of each email, including the ones other plugins add. */
	public function watch( \WC_Emails $mailer ): void {
		foreach ( $mailer->get_emails() as $email ) {
			// The first place where the order is known, before subject and content are built.
			foreach ( $this->ids( $email ) as $id ) {
				add_filter( "woocommerce_email_recipient_$id", array( $this, 'recipient' ), 999, 3 );
				// Emails to the shop too: their default text was written by the request that built them.
				add_filter( "woocommerce_email_additional_content_$id", array( $this, 'additional_content' ), 20, 3 );
				if ( ! $email->is_customer_email() ) {
					continue;
				}
				foreach ( array( 'subject', 'heading' ) as $field ) {
					add_filter( "woocommerce_email_{$field}_$id", fn( $text, $subject = null, $mail = null ) => $this->text( (string) $text, $field, $mail ), 20, 3 );
					add_filter( "woocommerce_email_{$field}_{$id}_paid", fn( $text, $subject = null, $mail = null ) => $this->text( (string) $text, "{$field}_paid", $mail ), 20, 3 );
				}
			}
		}
	}

	public function open( $allow, $email = null ) {
		if ( $email instanceof \WC_Email ) {
			$this->open[] = array(
				'id'       => spl_object_id( $email ),
				'forced'   => false,
				'switches' => did_action( 'switch_locale' ),
				'site'     => null,
			);
		}
		return $allow;
	}

	public function recipient( $recipient, $target = null, $email = null ) {
		$last = array_key_last( $this->open );
		if ( null === $last || ! $email instanceof \WC_Email || $this->open[ $last ]['id'] !== spl_object_id( $email )
			|| $this->open[ $last ]['forced'] ) {
			return $recipient;
		}
		$this->open[ $last ]['forced'] = true;
		$this->open[ $last ]['site']   = self::switched_since( $this->open[ $last ] );
		Language::enter( $this->provider, $this->email_language( $email, $target ) );
		$this->forget_default_texts( $email );
		// Written before the language was known.
		if ( $target instanceof \WC_Abstract_Order && isset( $email->placeholders['{order_date}'] ) && $target->get_date_created() ) {
			$email->placeholders['{order_date}'] = wc_format_datetime( $target->get_date_created() );
		}
		if ( $email instanceof \WC_Email_Customer_New_Account && ! empty( $email->set_password_url ) ) {
			$email->set_password_url = $this->account_address( (string) $email->set_password_url );
		}
		return $recipient;
	}

	public function close( $allow, $email = null ) {
		$places = $email instanceof \WC_Email ? array_keys( array_column( $this->open, 'id' ), spl_object_id( $email ), true ) : array();
		if ( ! $places ) {
			return $allow;
		}
		// Emails that were begun inside this one and never finished.
		$this->unwind( end( $places ) + 1 );
		$entry = array_pop( $this->open );
		if ( $entry['forced'] ) {
			Language::leave();
		}
		if ( ( $entry['site'] ?? self::switched_since( $entry ) ) || ! is_locale_switched() ) {
			return $allow;
		}
		// WooCommerce always restores one locale, also where it had none to switch to. Inside another
		// email or linguacart_run_in_language() that would be the locale of the outer text.
		$this->forget_plugin_locale();
		return false;
	}

	/** Emails left open by an exception end with the action that sent them. */
	public function guard_actions( $actions ) {
		foreach ( array_unique( (array) $actions ) as $action ) {
			// WooCommerce sends at 10.
			add_action( $action, fn() => $this->mark( $action ), 9, 0 );
			add_action( $action, fn() => $this->sweep( $action ), 11, 0 );
		}
		return $actions;
	}

	private function mark( string $key ): void {
		$this->marks[] = array(
			'key'   => $key,
			'depth' => count( $this->open ),
		);
	}

	private function sweep( string $key ): void {
		$places = array_keys( array_column( $this->marks, 'key' ), $key, true );
		if ( $places ) {
			$place = end( $places );
			$this->unwind( $this->marks[ $place ]['depth'] );
			array_splice( $this->marks, $place );
		}
	}

	/** Undoes what unfinished emails switched, down to the given number of open ones. */
	private function unwind( int $depth ): void {
		while ( count( $this->open ) > $depth ) {
			$entry = array_pop( $this->open );
			if ( $entry['forced'] ) {
				Language::leave();
			}
			if ( $entry['site'] ?? self::switched_since( $entry ) ) {
				wc_restore_locale();
			} else {
				$this->forget_plugin_locale();
			}
		}
	}

	/** @param array{switches: int} $entry */
	private static function switched_since( array $entry ): bool {
		return did_action( 'switch_locale' ) > $entry['switches'];
	}

	/** Added by WooCommerce for each email, needed until the last one is finished. */
	private function forget_plugin_locale(): void {
		if ( ! $this->open ) {
			remove_filter( 'plugin_locale', 'get_locale' );
		}
	}

	public function footer( $text ) {
		return $this->texts->get( 'email_footer', (string) $text );
	}

	public function additional_content( $content, $target = null, $email = null ) {
		// While an email is built, the default language needs its text read again as well.
		$language = Language::forced();
		$language = '' === $language ? Language::display( $this->provider ) : $language;
		if ( '' === $language || ! $email instanceof \WC_Email ) {
			return $content;
		}
		$id          = $this->setting_id( $email );
		$translation = $language === $this->provider->default_language() ? '' : ShopTexts::translation( "email:$id:additional_content", $language );
		if ( '' !== $translation ) {
			return $email->format_string( $translation );
		}
		// WooCommerce keeps the default text in the locale the email object was created in.
		$settings = (array) get_option( "woocommerce_{$id}_settings", array() );
		return isset( $settings['additional_content'] ) ? $content : $email->format_string( $email->get_default_additional_content() );
	}

	/**
	 * Names in an order are stored in the language it was placed in, or as the originals where the
	 * shop entered it. An email in another language gets its own, but only for names that come from
	 * a translation or an original: one changed by hand stays.
	 */
	public function item_name( $name, $item ) {
		if ( ! $this->shown_order( $item->get_order_id() ) ) {
			return $name;
		}
		if ( ! $item instanceof \WC_Order_Item_Product ) {
			return $item instanceof \WC_Order_Item_Shipping ? $this->shipping_name( (string) $name, $item ) : $name;
		}
		$product = $item->get_product();
		$wanted  = $product ? $product->get_name() : $name;
		if ( $wanted === $name ) {
			return $name;
		}
		foreach ( $this->provider->languages() as $language ) {
			if ( Language::run( $this->provider, $language, fn() => $product->get_name() ) === $name ) {
				return $wanted;
			}
		}
		return $name;
	}

	public function method_title( $title, $item ) {
		return $this->shown_order( $item->get_order_id() ) ? $this->shipping_name( (string) $title, $item ) : $title;
	}

	/** Name or details of a pickup location. */
	public function pickup_text( $text, $item, string $field ) {
		return is_string( $text ) && '' !== $text && $item instanceof \WC_Order_Item_Shipping && $this->shown_order( $item->get_order_id() )
			? $this->pickup->retranslate( $text, $field )
			: $text;
	}

	/**
	 * The payment name of an order is the one of the page it was paid on, which need not be the
	 * language of the order.
	 */
	public function payment_title( $title, $order ) {
		if ( ! $order instanceof \WC_Order || ! $this->mailed_order( $order->get_id() ) ) {
			return $title;
		}
		$id      = $order->get_payment_method();
		$gateway = WC()->payment_gateways()->payment_gateways()[ $id ] ?? null;
		// The settings stay readable for a method whose plugin has been switched off.
		$settings = (array) get_option( "woocommerce_{$id}_settings", array() );
		$original = $gateway ? ShopTexts::gateway_original( $gateway, 'title' ) : (string) ( $settings['title'] ?? '' );
		// The name of the default language counts too: the order may have been paid on such a page.
		return $this->retranslate(
			(string) $title,
			"gateway:$id:title",
			$original,
			function () use ( $gateway ): string {
				if ( ! $gateway ) {
					return '';
				}
				// Builds the default name again, in the language of the email.
				$gateway->init_form_fields();
				return (string) ( $gateway->form_fields['title']['default'] ?? '' );
			}
		);
	}

	public function enter_default(): void {
		Language::enter( $this->provider, $this->provider->default_language() );
	}

	public function remember_user( int $user_id ): void {
		$language = is_admin() && ! wp_doing_ajax() ? '' : $this->provider->current();
		if ( '' !== $language ) {
			update_user_meta( $user_id, self::META, $language );
		}
	}

	/** A heading or subject. $email is missing where another plugin calls the filter itself. */
	private function text( string $text, string $field, $email ): string {
		$language = Language::display( $this->provider );
		if ( '' === $language || ! $email instanceof \WC_Email ) {
			return $text;
		}
		// Refunds have one setting for full and one for partial refunds.
		if ( isset( $email->form_fields[ "{$field}_full" ] ) ) {
			$field .= empty( $email->partial_refund ) ? '_full' : '_partial';
		}
		$translation = ShopTexts::translation( 'email:' . $this->setting_id( $email ) . ":$field", $language );
		return '' === $translation ? $text : $email->format_string( $translation );
	}

	private function email_language( \WC_Email $email, $target ): string {
		if ( ! $email->is_customer_email() ) {
			return $this->provider->default_language();
		}
		if ( $target instanceof \WC_Abstract_Order ) {
			return $this->order_language( $target );
		}
		// Account emails: the language of the page the customer asks from, else the one of the account.
		$language = ( is_admin() && ! wp_doing_ajax() ) || wp_doing_cron() ? '' : $this->provider->current();
		if ( '' === $language && $target instanceof \WP_User ) {
			$language = (string) get_user_meta( $target->ID, self::META, true );
		}
		return $this->known( $language );
	}

	private function known( string $language ): string {
		return in_array( $language, $this->provider->languages(), true ) ? $language : $this->provider->default_language();
	}

	/**
	 * The IDs under which WooCommerce runs the filters of an email. The refund email changes its ID
	 * for a partial refund, after the filters are set up.
	 *
	 * @return string[]
	 */
	private function ids( \WC_Email $email ): array {
		return 'customer_refunded_order' === $email->id ? array( $email->id, 'customer_partially_refunded_order' ) : array( $email->id );
	}

	/** The ID the settings of an email are stored under. */
	private function setting_id( \WC_Email $email ): string {
		return 'WC_Email_Customer_Refunded_Order' === get_class( $email ) ? 'customer_refunded_order' : (string) $email->id;
	}

	/**
	 * An email object keeps the default text it used first, in the language of that moment. Texts
	 * the shop has not written itself are dropped, so that they are read again.
	 */
	private function forget_default_texts( \WC_Email $email ): void {
		$saved = (array) get_option( 'woocommerce_' . $this->setting_id( $email ) . '_settings', array() );
		foreach ( preg_grep( '/^(subject|heading)(_[a-z]+)?$/', array_keys( (array) $email->settings ) ) as $key ) {
			if ( empty( $saved[ $key ] ) ) {
				unset( $email->settings[ $key ] );
			}
		}
	}

	/** An address built before the language was known, moved to the account page of the language. */
	private function account_address( string $url ): string {
		$default = (int) get_option( 'woocommerce_myaccount_page_id' );
		$page    = (int) wc_get_page_id( 'myaccount' );
		if ( $page === $default || $default <= 0 ) {
			return $url;
		}
		$old = Language::run( $this->provider, $this->provider->default_language(), static fn() => (string) get_permalink( $default ) );
		return str_replace( $old, (string) get_permalink( $page ), $url );
	}

	/** The order, while an email about it is being built. */
	private function mailed_order( int $order_id ): ?\WC_Order {
		if ( '' === Language::forced() || ! $this->open || $order_id <= 0 ) {
			return null;
		}
		$order = wc_get_order( $order_id );
		return $order instanceof \WC_Order ? $order : null;
	}

	/**
	 * The same, and orders the shop has entered in the admin on the pages of the customer, above all
	 * the one to pay. Their names were never seen in another language.
	 */
	private function shown_order( int $order_id ): ?\WC_Order {
		$order = $this->mailed_order( $order_id );
		if ( $order || $order_id <= 0 || '' !== Language::forced() || '' === Language::display( $this->provider ) ) {
			return $order;
		}
		$order = wc_get_order( $order_id );
		return $order instanceof \WC_Order && 'admin' === $order->get_created_via() ? $order : null;
	}

	private function shipping_name( string $stored, \WC_Order_Item_Shipping $item ): string {
		$method = $item->get_method_id();
		if ( 'pickup_location' === $method ) {
			return $this->pickup->retranslate( $stored, 'label' );
		}
		$instance = (int) $item->get_instance_id();
		$settings = (array) get_option( "woocommerce_{$method}_{$instance}_settings", array() );
		return $this->retranslate(
			$stored,
			"shipping:$method:$instance:title",
			(string) ( $settings['title'] ?? '' ),
			// A new instance has its default name in the language of the email.
			static function () use ( $instance ): string {
				$shipping = \WC_Shipping_Zones::get_shipping_method( $instance );
				return $shipping ? (string) $shipping->title : '';
			}
		);
	}

	/**
	 * Replaces a stored name only where it is the text as the shop or WooCommerce calls it, in the
	 * default language or translated. Other names stay.
	 *
	 * @param callable():string $by_default WooCommerce's own name, where the shop saved none.
	 */
	private function retranslate( string $stored, string $key, string $original, callable $by_default ): string {
		$given = array_filter( array_map( static fn( $language ) => ShopTexts::translation( $key, $language ), $this->provider->languages() ) );
		$saved = '' === $original ? Language::run( $this->provider, $this->provider->default_language(), $by_default ) : $original;
		if ( $stored !== $saved && ! in_array( $stored, $given, true ) ) {
			return $stored;
		}
		$wanted = ShopTexts::translation( $key, Language::display( $this->provider ) );
		if ( '' === $wanted ) {
			$wanted = '' === $original ? $by_default() : $original;
		}
		return '' === $wanted ? $stored : $wanted;
	}
}
