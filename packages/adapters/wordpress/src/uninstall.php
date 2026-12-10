<?php
/**
 * Fired when the Pawge WordPress plugin is uninstalled (deleted).
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

delete_option( 'pawge_options' );
