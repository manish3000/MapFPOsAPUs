async function main() {
  try {
    const res = await fetch('https://amche.in/layers/osm-boundaries-india.json');
    if (res.ok) {
      console.log('osm-boundaries-india:', await res.text());
    } else {
      console.log('status:', res.status);
    }
  } catch (e) {
    console.error(e);
  }
}
main();
