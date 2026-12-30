#include <algorithm>
#include <cmath>
#include <cstdint>
#ifdef WITH_OPENCV
#include <opencv2/opencv.hpp>
#include <cstdlib>
#endif

struct Return { float right, forward, height, intensity, azimuth; };
struct Estimate { float steering, obstacle, stop, rows, x, y, width, height, confidence,offset,left,right,lb,rb,nl,nr,skipped; };
#include "lane.hpp"

extern "C" int perceive(const unsigned char* rgba, const Return* cloud, int count,
                        Estimate* result,double prior) {
    *result = {};result->obstacle=result->stop=100;
    int red = 0;
#ifdef WITH_OPENCV
    try {
        cv::Mat frame(360,640,CV_8UC4,const_cast<unsigned char*>(rgba));
        if (const char* model=std::getenv("STOP_ONNX")) {
            // Single-class YOLOv8 ONNX, 640 square input, raw [1,5,N] output.
            static auto net=cv::dnn::readNetFromONNX(model);
            cv::Mat padded, rgb;
            cv::cvtColor(frame,rgb,cv::COLOR_RGBA2RGB);
            cv::copyMakeBorder(rgb,padded,140,140,0,0,cv::BORDER_CONSTANT,cv::Scalar::all(114));
            net.setInput(cv::dnn::blobFromImage(padded,1./255));
            auto out=net.forward();
            if(out.dims!=3 || out.size[0]!=1 || out.size[1]!=5 || out.type()!=CV_32F) return -1;
            const int n=out.size[2];
            const float* p=out.ptr<float>();
            for(int i=0;i<n;++i){
                float score=p[4*n+i];
                if(score<.45f || score<=result->confidence)continue;
                result->confidence=score;
                result->width=p[2*n+i]; result->height=p[3*n+i];
                result->x=p[i]-result->width/2;
                result->y=p[n+i]-140-result->height/2;
            }
            red=result->confidence>0?51:0;
        } else
#endif
        {
            for(int y=0;y<360;y+=2)for(int x=0;x<640;x+=2){
                auto p=rgba+4*(640*y+x);
                red+=p[0]>155 && p[1]<70 && p[2]<80;
            }
        }
        lane::detect(rgba,prior,*result);
        // Half-metre depth clusters reject isolated hits in the forward corridor.
        std::array<int,130> hits{};
        std::array<float,130> ranges;
        ranges.fill(100);
        for(int i=0;i<count;++i){
            auto [x,z,y,intensity,angle]=cloud[i];
            if(z<=0)continue;
            if(z>0 && z<65 && std::abs(x)<1 && y>.3 && y<1.8){
                const int bin=static_cast<int>(z*2);
                ranges[bin]=std::min(ranges[bin],z);
                if(++hits[bin]>=3)result->obstacle=std::min(result->obstacle,ranges[bin]);
            }
            if(red>50 && intensity>.5 && std::abs(x)<.6)result->stop=std::min(result->stop,z);
        }
#ifdef WITH_OPENCV
    } catch(const cv::Exception&) { return -1; }
#endif
    return 0;
}
