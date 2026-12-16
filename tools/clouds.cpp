// Bake a hemispherical two-layer cloud field for tools/build_sky.py.
// Units are kilometres. Channels contain transmittance loss, integrated direct
// and sky scattering, and high cirrus. No per-frame ray marching is required.
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <fstream>
#include <thread>
#include <vector>

namespace {
using std::max;
using std::min;
constexpr float TAU = 6.28318530718f;
constexpr int N = 64;
float lattice[N * N * N];
inline float lerp(float a, float b, float f) { return a + (b - a) * f; }
inline float sat(float x) { return min(1.f, max(0.f, x)); }
inline float s(float x) { return x * x * (3.f - 2.f * x); }
inline float smooth(float lo, float hi, float a) { return s(sat((a - lo) / (hi - lo))); }
inline uint32_t mixBits(uint32_t n) {
    n = (n ^ (n >> 16)) * 0x7feb352du;
    n = (n ^ (n >> 15)) * 0x846ca68bu;
    return n ^ (n >> 16);
}
inline float randomFloat(uint32_t n) { return mixBits(n) * (1.f / 4294967295.f); }

inline float field(float x, float y, float z) {
    int a = std::floor(x), b = std::floor(y), c = std::floor(z);
    float dx = s(x-a), dy = s(y-b), dz = s(z-c);
    int x0 = a & (N-1), x1 = (a+1) & (N-1);
    int y0 = (b & (N-1))*N, y1 = ((b+1) & (N-1))*N;
    int z0 = (c & (N-1))*N*N, z1 = ((c+1) & (N-1))*N*N;
    auto gather = [&](int yz){ return lerp(lattice[yz+x0], lattice[yz+x1], dx); };
    return lerp(lerp(gather(y0+z0), gather(y1+z0), dy),
                lerp(gather(y0+z1), gather(y1+z1), dy), dz);
}

// Sheared, rotated octaves reduce directional grid structure. Denser turbulent
// cores create cloud heads with softer, more eroded margins.
inline float density(float x, float y, float z, float clearance, bool shadow = false) {
    float h = (y - 1.42f) / 1.57f;
    if (h < 0 || h > 1) return 0;
    float a = field(.28f*x+10.11f, .135f*y+20.59f, .28f*z+2.77f);
    float b = field(.66f*x+.51f*z, 1.57f*y-1.83f, .66f*z-.51f*x);
    float c = field(1.98f*z+.66f*y, 1.32f*x-.72f*z, 3.2f*y-.51f*x);
    float base = .048f*(a-.5f)+.086f*(b-.5f)+.072f*(c-.5f);
    const float taper = .27f*smooth(0.155f,0.f,h-base)+.27f*h+.07f*h*h;
    const float edge = .485f + taper + clearance;
    float n = .38f*a + .27f*b + .14f*c;
    if (n + .21f < edge) return 0;
    if (shadow) return sat((n+.06f+.089f*field(4.08f*x,6.16f*y,3.97f*z)-edge)*9.5f);
    float warp = (b-.5f)*.18f + (c-.5f)*.11f;
    x += warp;
    y += .7f*warp;
    z -= warp;
    n += .089f*field(4.08f*x,6.16f*y,3.97f*z)
       + .060f*field(8.59f*z+1.23f*x,6.17f*x-3.21f*z,11.36f*y);
    if (n + .078f < edge) return 0;
    n += .041f*field(17.1f*x,25.1f*y,16.9f*z)
       + .024f*field(44.6f*y,31.4f*z,28.4f*x)
       + .013f*field(65.3f*z,47.f*x,92.4f*y) - .0085f;
    return sat((n-edge)*10.5f);
}
inline float wisps(float x, float z) {
    float q=field(x*.85f,z*1.72f,1.36f)+.35f*field(z*4.4f,x*1.5f,.32f);
    float v=z+q*.46f+.21f*x+.063f*field(4.7f*x,7.3f*z,4.71f)+.02f*field(17.f*x,23.f*z,.1f);
    float w=x+.13f*z+.27f*q;
    float n=.39f*field(w*.35f,v*.65f,4.33f) + .21f*field(v*2.92f,w*.89f,1.1f)
           +.15f*field(w*1.7f,v*5.7f,1.32f) + .12f*field(w*2.7f,v*11.5f,7.65f)
           +.08f*field(v*21.3f,w*4.9f,1.2f) + .05f*field(w*9.f,v*41.f,.2f);
    return smooth(.40f,.76f,n);
}
uint8_t toByte(float x) { return (uint8_t) std::lround(255*sat(x)); }
}

int main(int argc, char** argv) {
    if (argc != 4) return 1;
    const int width = std::atoi(argv[1]), height = std::atoi(argv[2]);
    if (width < 256 || height < 64) return 1;
    for (int i=0; i<N*N*N; ++i) lattice[i] = randomFloat(78245+i);
    std::vector<uint8_t> out((size_t)width*height*4);
    std::atomic<int> next{0};
    auto render = [&]{
        for (;;) {
            int row=next++;
            if (row>=height) return;
            float dy = 1.f-(row+.5f)/height*1.029f;
            if (dy<.025f) continue;
            float ground = sqrtf(max(0.f,1.f-dy*dy));
            float farDist = min(34.f, 2.99f/dy);
            float closeDist = min(farDist,1.42f/dy);
            int steps = int(min(154.f,24.f+10.2f*(farDist-closeDist)));
            float step = (farDist-closeDist)/steps;
            for (int col=0; col<width; col++) {
                uint32_t i=col+row*width;
                float az = ((col+.5f)/width-.5f)*TAU;
                float dx = sinf(az)*ground, dz=-cosf(az)*ground;
                float gap=(dx+.021f)*(dx+.021f)+(dy-.282f)*(dy-.282f)+(dz+.959f)*(dz+.959f);
                float clearance=.24f*expf(-gap*105.f);
                float alpha=0.f, direct=0.f, ambient=0.f;
                float t=closeDist+step*randomFloat(i+4477);
                for (int k=0;k<steps && alpha<.997f;k++,t+=step) {
                    float x=dx*t, y=dy*t, z=dz*t;
                    float d=density(x,y,z,clearance);
                    if (d<.0001f) continue;
                    float lit=0.f;
                    for (float r:{.075f,.18f,.38f,.72f,1.2f}) {
                        lit += density(x-.87f*r,y-.138f*r,z-.45f*r,clearance,true)*(.55f+1.66f*r);
                    }
                    float weight=(1.f-alpha)*(1.f-expf(-d*step*10.4f));
                    direct+=weight*expf(-lit*1.95f);
                    ambient+=weight*sat((y-1.42f)*.62f);
                    alpha+=weight;
                }
                out[i*4]=toByte(alpha);
                out[i*4+1]=toByte(direct);
                out[i*4+2]=toByte(ambient);
                out[i*4+3]=toByte(wisps(dx/(.054f+dy),dz/(.054f+dy)));
            }
        }
    };
    std::vector<std::thread> jobs;
    const auto workers=std::min(6u,std::max(1u,std::thread::hardware_concurrency()));
    for(unsigned i=0;i<workers;i++) jobs.emplace_back(render);
    for(auto& thread:jobs) thread.join();
    std::ofstream f(argv[3],std::ios::binary);
    f.write((const char*)out.data(),out.size());
    return !f;
}
