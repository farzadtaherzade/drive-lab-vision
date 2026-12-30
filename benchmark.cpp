#include "brain.cpp"
#include <chrono>
#include <fstream>
#include <iostream>
#include <vector>

// Measure just the ground projection and fit, excluding transport and LiDAR.
int main(int argc,char** argv){
    if(argc!=2)return 1;
    std::ifstream input(argv[1],std::ios::binary);
    std::vector<unsigned char> frame(640*360*4);
    std::vector<double> times;
    double sum=0;
    while(input.read(reinterpret_cast<char*>(frame.data()),frame.size())){
        for(int i=0;i<101;i++){
            Estimate out{};
            auto start=std::chrono::steady_clock::now();
            lane::detect(frame.data(),0,out);
            double us=std::chrono::duration<double,std::micro>(std::chrono::steady_clock::now()-start).count();
            sum+=out.offset;
            if(i)times.push_back(us);
        }
    }
    if(times.empty()||input.gcount())return 2;
    std::sort(times.begin(),times.end());
    std::cout<<times.size()<<" fits, median "<<times[times.size()/2]<<" us, p95 "<<times[times.size()*95/100]<<" us, checksum "<<sum<<"\n";
}
