<!doctype html>
<html <?php language_attributes(); ?>>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><?php wp_head(); ?></head>
<body <?php body_class(); ?>>
<main>
<?php
while ( have_posts() ) {
	the_post();
	echo '<article><h1><a href="' . esc_url( get_permalink() ) . '">' . esc_html( get_the_title() ) . '</a></h1>';
	the_content();
	echo '</article>';
}
?>
</main>
<a id="to-shop" href="<?php echo esc_url( wc_get_page_permalink( 'shop' ) ); ?>">shop</a>
<div id="search"><?php get_product_search_form(); ?></div>
<?php wp_footer(); ?>
</body>
</html>
