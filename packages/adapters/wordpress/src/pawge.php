<?php
/**
 * Plugin Name:       Pawge
 * Plugin URI:        https://github.com/muquew/pawge
 * Description:       A lightweight, page-aware web pet that lives on your WordPress site — zero external requests, zero tracking, and built-in privacy-zone avoidance.
 * Version:           0.1.6
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Pawge Contributors
 * License:           Apache-2.0
 * License URI:       https://www.apache.org/licenses/LICENSE-2.0
 * Text Domain:       pawge
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'PAWGE_VERSION', '0.1.6' );
define( 'PAWGE_PLUGIN_FILE', __FILE__ );
define( 'PAWGE_OPTION_KEY', 'pawge_options' );

if ( file_exists( __DIR__ . '/i18n.php' ) ) {
	require_once __DIR__ . '/i18n.php';
}
if ( ! function_exists( 'pawge_t' ) ) {
	function pawge_t( $key ) {
		return $key;
	}
}

/**
 * Default plugin options.
 *
 * @return array<string, mixed>
 */
function pawge_default_options() {
	return array(
		'enabled'        => '1',
		'pet_source'     => 'bookmark',
		'custom_pet_url' => '',
		'autonomy'       => '1',
		'spawn'          => 'bottom-right',
		'size'           => 116,
	);
}

/**
 * Allowed spawn presets matching Pawge runtime contract.
 *
 * @return array<string, string>
 */
function pawge_spawn_choices() {
	return array(
		'bottom-right'  => pawge_t( 'spawn.bottomRight' ),
		'bottom-left'   => pawge_t( 'spawn.bottomLeft' ),
		'bottom-center' => pawge_t( 'spawn.bottomCenter' ),
	);
}

/**
 * Read saved options merged with defaults.
 *
 * @return array<string, mixed>
 */
function pawge_get_options() {
	$defaults = pawge_default_options();
	$saved    = get_option( PAWGE_OPTION_KEY, array() );
	if ( ! is_array( $saved ) ) {
		$saved = array();
	}
	return wp_parse_args( $saved, $defaults );
}

/**
 * Initialize default options on first plugin activation.
 *
 * @return void
 */
function pawge_activate() {
	if ( false === get_option( PAWGE_OPTION_KEY, false ) ) {
		add_option( PAWGE_OPTION_KEY, pawge_default_options() );
	}
}
register_activation_hook( __FILE__, 'pawge_activate' );

/**
 * Sanitize and validate plugin settings before persisting to wp_options.
 *
 * @param mixed $raw Raw POST option input.
 * @return array<string, mixed>
 */
function pawge_sanitize_options( $raw ) {
	$input    = is_array( $raw ) ? $raw : array();
	$defaults = pawge_default_options();

	$enabled    = ( ! empty( $input['enabled'] ) && '1' === (string) $input['enabled'] ) ? '1' : '0';
	$pet_source = ( isset( $input['pet_source'] ) && in_array( (string) $input['pet_source'], array( 'bookmark', 'custom' ), true ) )
		? (string) $input['pet_source']
		: $defaults['pet_source'];

	$custom_pet_url = '';
	if ( isset( $input['custom_pet_url'] ) ) {
		$trimmed = trim( (string) wp_unslash( $input['custom_pet_url'] ) );
		if ( '' !== $trimmed ) {
			$cleaned = esc_url_raw( $trimmed, array( 'http', 'https' ) );
			if ( '' !== $cleaned && ( 0 === strpos( $cleaned, 'http://' ) || 0 === strpos( $cleaned, 'https://' ) || 0 === strpos( $cleaned, '/' ) ) ) {
				$custom_pet_url = $cleaned;
			} else {
				add_settings_error(
					PAWGE_OPTION_KEY,
					'pawge_invalid_custom_url',
					pawge_t( 'err.invalidCustomUrl' ),
					'error'
				);
			}
		}
	}

	if ( 'custom' === $pet_source && '' === $custom_pet_url ) {
		add_settings_error(
			PAWGE_OPTION_KEY,
			'pawge_empty_custom_url',
			pawge_t( 'warn.emptyCustomUrl' ),
			'warning'
		);
	}

	$autonomy = ( ! empty( $input['autonomy'] ) && '1' === (string) $input['autonomy'] ) ? '1' : '0';

	$spawn_choices = array_keys( pawge_spawn_choices() );
	$spawn         = ( isset( $input['spawn'] ) && in_array( (string) $input['spawn'], $spawn_choices, true ) )
		? (string) $input['spawn']
		: $defaults['spawn'];

	$size = isset( $input['size'] ) ? absint( $input['size'] ) : $defaults['size'];
	if ( $size < 64 ) {
		$size = 64;
	} elseif ( $size > 320 ) {
		$size = 320;
	}

	return array(
		'enabled'        => $enabled,
		'pet_source'     => $pet_source,
		'custom_pet_url' => $custom_pet_url,
		'autonomy'       => $autonomy,
		'spawn'          => $spawn,
		'size'           => $size,
	);
}

/**
 * Resolve final frontend petpack URL (local asset by default; zero external requests).
 *
 * @param array<string, mixed> $opts Sanitized options.
 * @return string
 */
function pawge_resolve_pet_url( $opts ) {
	if ( 'custom' === $opts['pet_source'] && ! empty( $opts['custom_pet_url'] ) ) {
		return (string) $opts['custom_pet_url'];
	}
	return plugins_url( 'assets/packs/bookmark.petpack.json', PAWGE_PLUGIN_FILE );
}

/**
 * Enqueue locally bundled runtime script on frontend pages when enabled.
 *
 * @return void
 */
function pawge_enqueue_frontend_assets() {
	if ( is_admin() ) {
		return;
	}
	$opts = pawge_get_options();
	if ( '1' !== (string) $opts['enabled'] ) {
		return;
	}

	wp_enqueue_script(
		'pawge-runtime',
		plugins_url( 'assets/pawge.min.js', PAWGE_PLUGIN_FILE ),
		array(),
		PAWGE_VERSION,
		true
	);
}
add_action( 'wp_enqueue_scripts', 'pawge_enqueue_frontend_assets' );

/**
 * Inject zero-config data-pawge-* attributes onto the runtime script tag.
 *
 * @param string $tag    Generated HTML script tag.
 * @param string $handle Script handle name.
 * @param string $src    Script URL.
 * @return string
 */
function pawge_script_loader_tag( $tag, $handle, $src ) {
	if ( 'pawge-runtime' !== $handle || is_admin() ) {
		return $tag;
	}
	$opts = pawge_get_options();
	if ( '1' !== (string) $opts['enabled'] ) {
		return $tag;
	}

	$pet_url  = pawge_resolve_pet_url( $opts );
	$autonomy = ( '1' === (string) $opts['autonomy'] ) ? 'true' : 'false';
	$spawn    = in_array( $opts['spawn'], array_keys( pawge_spawn_choices() ), true )
		? (string) $opts['spawn']
		: 'bottom-right';
	$size     = max( 64, min( 320, absint( $opts['size'] ) ) );

	$attrs = sprintf(
		' data-pawge-pet="%s" data-pawge-autonomy="%s" data-pawge-spawn="%s" data-pawge-size="%d"',
		esc_attr( $pet_url ),
		esc_attr( $autonomy ),
		esc_attr( $spawn ),
		$size
	);
	if ( false === stripos( $tag, ' defer' ) ) {
		$attrs .= ' defer';
	}

	$updated = preg_replace( '/<script\b/i', '<script' . $attrs, $tag, 1 );
	return null !== $updated ? $updated : $tag;
}
add_filter( 'script_loader_tag', 'pawge_script_loader_tag', 10, 3 );

/**
 * Register Settings API fields and native Options page under Settings -> Pawge.
 *
 * @return void
 */
function pawge_register_settings() {
	register_setting(
		'pawge_settings_group',
		PAWGE_OPTION_KEY,
		array(
			'type'              => 'array',
			'sanitize_callback' => 'pawge_sanitize_options',
			'default'           => pawge_default_options(),
		)
	);

	add_settings_section(
		'pawge_main_section',
		pawge_t( 'section.title' ),
		'pawge_render_section_intro',
		'pawge-settings'
	);

	add_settings_field( 'pawge_enabled', pawge_t( 'field.enabled' ), 'pawge_field_enabled', 'pawge-settings', 'pawge_main_section', array( 'label_for' => 'pawge-enabled' ) );
	add_settings_field( 'pawge_pet_source', pawge_t( 'field.petSource' ), 'pawge_field_pet_source', 'pawge-settings', 'pawge_main_section' );
	add_settings_field( 'pawge_autonomy', pawge_t( 'field.autonomy' ), 'pawge_field_autonomy', 'pawge-settings', 'pawge_main_section', array( 'label_for' => 'pawge-autonomy' ) );
	add_settings_field( 'pawge_spawn', pawge_t( 'field.spawn' ), 'pawge_field_spawn', 'pawge-settings', 'pawge_main_section', array( 'label_for' => 'pawge-spawn' ) );
	add_settings_field( 'pawge_size', pawge_t( 'field.size' ), 'pawge_field_size', 'pawge-settings', 'pawge_main_section', array( 'label_for' => 'pawge-size' ) );
}
add_action( 'admin_init', 'pawge_register_settings' );

/**
 * Add Settings submenu page.
 *
 * @return void
 */
function pawge_add_options_page() {
	add_options_page(
		pawge_t( 'page.title' ),
		'Pawge',
		'manage_options',
		'pawge-settings',
		'pawge_render_settings_page'
	);
}
add_action( 'admin_menu', 'pawge_add_options_page' );

/**
 * Add direct Settings link on Plugins admin list.
 *
 * @param array<int, string> $links Existing plugin action links.
 * @return array<int, string>
 */
function pawge_plugin_action_links( $links ) {
	$url = admin_url( 'options-general.php?page=pawge-settings' );
	array_unshift(
		$links,
		sprintf( '<a href="%s">%s</a>', esc_url( $url ), esc_html( pawge_t( 'action.settings' ) ) )
	);
	return $links;
}
add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), 'pawge_plugin_action_links' );

/**
 * Render settings section intro.
 *
 * @return void
 */
function pawge_render_section_intro() {
	echo '<p>' . esc_html( pawge_t( 'section.intro' ) ) . '</p>';
}

/**
 * Render enabled checkbox field.
 *
 * @return void
 */
function pawge_field_enabled() {
	$opts = pawge_get_options();
	printf(
		'<label><input type="checkbox" id="pawge-enabled" name="%1$s[enabled]" value="1" %2$s /> %3$s</label>',
		esc_attr( PAWGE_OPTION_KEY ),
		checked( '1', (string) $opts['enabled'], false ),
		esc_html( pawge_t( 'field.enabledLabel' ) )
	);
}

/**
 * Render pet selection radio and custom URL field.
 *
 * @return void
 */
function pawge_field_pet_source() {
	$opts = pawge_get_options();
	?>
	<fieldset>
		<label style="display:block;margin-bottom:6px;">
			<input type="radio" id="pawge-pet-bookmark" name="<?php echo esc_attr( PAWGE_OPTION_KEY ); ?>[pet_source]" value="bookmark" <?php checked( 'bookmark', (string) $opts['pet_source'] ); ?> />
			<?php echo esc_html( pawge_t( 'field.petBookmark' ) ); ?>
		</label>
		<label style="display:block;margin-bottom:6px;">
			<input type="radio" id="pawge-pet-custom" name="<?php echo esc_attr( PAWGE_OPTION_KEY ); ?>[pet_source]" value="custom" <?php checked( 'custom', (string) $opts['pet_source'] ); ?> />
			<?php echo esc_html( pawge_t( 'field.petCustom' ) ); ?>
		</label>
		<input
			type="text"
			id="pawge-custom-pet-url"
			name="<?php echo esc_attr( PAWGE_OPTION_KEY ); ?>[custom_pet_url]"
			value="<?php echo esc_attr( (string) $opts['custom_pet_url'] ); ?>"
			class="regular-text code"
			placeholder="/wp-content/uploads/my-pet.petpack.json"
			aria-label="<?php echo esc_attr( pawge_t( 'field.petCustomAria' ) ); ?>"
		/>
		<p class="description"><?php echo esc_html( pawge_t( 'field.petCustomDesc' ) ); ?></p>
	</fieldset>
	<?php
}

/**
 * Render autonomy checkbox field.
 *
 * @return void
 */
function pawge_field_autonomy() {
	$opts = pawge_get_options();
	printf(
		'<label><input type="checkbox" id="pawge-autonomy" name="%1$s[autonomy]" value="1" %2$s /> %3$s</label>',
		esc_attr( PAWGE_OPTION_KEY ),
		checked( '1', (string) $opts['autonomy'], false ),
		esc_html( pawge_t( 'field.autonomyLabel' ) )
	);
}

/**
 * Render spawn preset select field.
 *
 * @return void
 */
function pawge_field_spawn() {
	$opts    = pawge_get_options();
	$choices = pawge_spawn_choices();
	echo '<select id="pawge-spawn" name="' . esc_attr( PAWGE_OPTION_KEY ) . '[spawn]">';
	foreach ( $choices as $val => $label ) {
		printf(
			'<option value="%s" %s>%s</option>',
			esc_attr( $val ),
			selected( $val, (string) $opts['spawn'], false ),
			esc_html( $label )
		);
	}
	echo '</select>';
}

/**
 * Render slot size field.
 *
 * @return void
 */
function pawge_field_size() {
	$opts = pawge_get_options();
	printf(
		'<input type="number" id="pawge-size" name="%1$s[size]" value="%2$d" min="64" max="320" step="2" class="small-text" /> px <p class="description">%3$s</p>',
		esc_attr( PAWGE_OPTION_KEY ),
		absint( $opts['size'] ),
		esc_html( pawge_t( 'field.sizeDesc' ) )
	);
}

/**
 * Render the admin settings page wrapper.
 *
 * @return void
 */
function pawge_render_settings_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	?>
	<div class="wrap">
		<h1><?php echo esc_html( get_admin_page_title() ); ?></h1>
		<form action="options.php" method="post">
			<?php
			settings_fields( 'pawge_settings_group' );
			do_settings_sections( 'pawge-settings' );
			submit_button( pawge_t( 'btn.save' ) );
			?>
		</form>
	</div>
	<?php
}
