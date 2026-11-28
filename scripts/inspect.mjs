import { fromFile } from "geotiff";
for (const f of process.argv.slice(2)) {
  const t = await fromFile(f);
  const im = await t.getImage();
  console.log(
    f.split(/[\\/]/).pop(), im.getWidth(), im.getHeight(),
    im.getBoundingBox().map((v) => v.toFixed(4)).join(","),
    im.getResolution().map((v) => v.toExponential(4)).join(","),
    JSON.stringify(im.fileDirectory.SampleFormat), JSON.stringify(im.fileDirectory.BitsPerSample),
    JSON.stringify(im.getGDALNoData())
  );
}
