## EMSCRIPTEN
```sh
emcc --version
top -o %CPU

git clone https://github.com/emscripten-core/emsdk.git
cd emsdk
  ./emsdk install latest
  ./emsdk activate latest
  source ./emsdk_env.sh

emsdk/upstream/bin/
  wasm-opt -Oz opencv.wasm -o opencv.wasm
  wasm-objdump -h build_wasm/bin/opencv.wasm
```

## CMAKE OPENCV (5.x 4MB)
```sh
$HOME/<opencv> # src (unzip)
$HOME/<opencv_build> # dst (js+wasm)
```

```py
# FIXIT segmentation namespace [config imgproc IntelligentScissorsMB]
# $HOME/<opencv>/ /modules/js_bindings_generator/gen/bindings.cpp
# $HOME/<opencv>/modules/js/src/core_bindings.cpp
#  #ifdef OPENCV_IMGPROC_SEGMENTATION_HPP
#  using namespace cv::segmentation;  // FIXIT
#  #endif

printf "#ifdef __cplusplus\nnamespace cv { namespace segmentation {} }\n#endif\n" > /tmp/cv_ns_fix.h

python3 "$HOME/<opencv>/platforms/js/build_js.py" \
  --cmake_option="-Wno-dev" \
  --build_wasm \
  --disable_single_file \
  --simd \
  --config="$HOME/<opencv>/platforms/js/opencv_js.config.py" \
  --cmake_option="-DBUILD_LIST=core,imgproc,js" \
  --cmake_option="-DBUILD_opencv_imgcodecs=OFF" \
  --cmake_option="-DOPENCV_ALGO_HINT_DEFAULT=ALGO_HINT_APPROX" \
  --cmake_option="-DWITH_PTHREADS_PF=OFF" \
  --cmake_option="-DCV_TRACE=OFF" \
  --cmake_option="-DCMAKE_BUILD_TYPE=MinSizeRel" \
  --build_flags="-w -Os -flto -include /tmp/cv_ns_fix.h -s INITIAL_MEMORY=16MB -s MAXIMUM_MEMORY=64MB -s ALLOW_MEMORY_GROWTH=1 -s ENVIRONMENT=web" \
  "$HOME/<opencv_build>"


# optimize
wasm-opt -Os --converge --strip-debug --strip-producers --all-features $HOME/<opencv_build>/bin/opencv_js.wasm -o $HOME/<opencv_build>/bin/opencv_js.wasm

rm -rf $HOME/<opencv_build> CMakeCache.txt CMakeFiles
cd $HOME/<opencv_build>
  make -j1 opencv.js
```

```js
//0. Promise-returning factory/module, so await window.cv works without onRuntimeInitialized
-sMODULARIZE=1
//1. compile for ESModules strict mode
-sEXPORT_ES6=1
//2. append to end of opencv.js
export default cv;
//3. let Vite's CommonJS/UMD plugin read module.exports
/src/vendors/opencv.*
```

## BUILD FLAGS
```py
## wasm-opt flags (size, speed)
  -Os
  -Oz
  --converge
  --strip-debug
  --strip-producers
  --all-features
    --enable-simd
    --enable-bulk-memory-opt
    --enable-nontrapping-float-to-int
  --low-memory-unused

## cmake flags
 --clean_build_dir
 # build version warnings, compression, link time optimization, fix hpp namespace header
  --config_only
  --cmake_option="-Wno-dev"
  --cmake_option="--no-warn-unused-cli"
  --cmake_option="-DCMAKE_CXX_STANDARD=17"
  # whitelist
  --cmake_option="-DBUILD_opencv_imgproc=ON"
  --cmake_option="-DBUILD_LIST=core,imgproc,js"
  --build_flags="-w -Os -flto -include /tmp/cv_ns_fix.h"
   -s INITIAL_MEMORY=16MB -s MAXIMUM_MEMORY=256MB -s ALLOW_MEMORY_GROWTH=1
   -s FILESYSTEM=0 -s ASSERTIONS=0
   -s ENVIRONMENT=web,worker -s SUPPORT_BASE64_EMBEDDING=0
   -s DISABLE_EXCEPTION_CATCHING=1

   -fno-exceptions -fno-rtti
   -D"define=define{}"
  --cmake_option="-DOPENCV_ALGO_HINT_DEFAULT=ALGO_HINT_APPROX"

 # debug symbol, compile optimize level
  --cmake_option="-DCMAKE_BUILD_TYPE=Release"
  --cmake_option="-DCMAKE_CXX_FLAGS=-Oz"
  --cmake_option="-DCMAKE_C_FLAGS=-Oz"
  --cmake_option="-DCV_DISABLE_OPTIMIZATION=OFF"
 # environment, internal trace, math wrapper
  --cmake_option="-DCMAKE_BUILD_TYPE=MinSizeRel"
  --cmake_option="-DCV_TRACE=OFF"
  --cmake_option="-DWITH_OPENCL=OFF"
  --cmake_option="-DWITH_ITT=OFF"
  --cmake_option="-DBUILD_opencv_world=OFF"
 # access or dead code
  --cmake_option="-DWITH_PTHREADS_PF=OFF"
  --cmake_option="-DBUILD_ZLIB=OFF"
 # codec
  --cmake_option="-DBUILD_opencv_imgcodecs=OFF" \
  #--cmake_option="-DWITH_IMGCODEC_GIF=OFF"
  #--cmake_option="-DWITH_IMGCODEC_HDR=OFF"
  #--cmake_option="-DWITH_IMGCODEC_SUNRASTER=OFF"
  #--cmake_option="-DWITH_IMGCODEC_PXM=OFF"
  #--cmake_option="-DWITH_IMGCODEC_PFM=OFF"
  #
  #--cmake_option="-DWITH_WEBP=OFF"
  #--cmake_option="-DWITH_PNG=OFF"
  #--cmake_option="-DWITH_JPEG=OFF"
  #--cmake_option="-DWITH_OPENJPEG=OFF"
  #--cmake_option="-DWITH_TIFF=OFF"
  #--cmake_option="-DWITH_JASPER=OFF"
  #--cmake_option="-DWITH_OPENEXR=OFF"
 # module override (4-2MB?)
  --cmake_option="-DBUILD_PROTOBUF=OFF" \
  --cmake_option="-DWITH_PROTOBUF=OFF" \
  --cmake_option="-DBUILD_opencv_dnn=OFF"
  --cmake_option="-DOPENCV_DNN_OPENCL=OFF"
  # helper may break if mismatched trigger binding
  #--cmake_option="-DBUILD_opencv_dnn=OFF"
  #--cmake_option="-DBUILD_opencv_calib3d=OFF"
  #--cmake_option="-DBUILD_opencv_features2d=OFF"
  #--cmake_option="-DBUILD_opencv_objdetect=OFF"
  #--cmake_option="-DBUILD_opencv_photo=OFF"
  #--cmake_option="-DBUILD_opencv_video=OFF"
  #--cmake_option="-DBUILD_opencv_stitching=OFF"
 # typeface
  --cmake_option="-DWITH_FREETYPE=OFF"
  --cmake_option="-DWITH_HARFBUZZ=OFF"
```

## DOPENCV_
```py
# test...
```
